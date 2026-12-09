const mongoose = require("mongoose");
const User = require("../models/User");

// Maximum Pinned Chats
const MAX_PINNED_CHATS = 3;

// ======================================
// PIN OR UNPIN CHAT
// ======================================

const togglePinChat = async (req, res) => {
  try {
    const { userId } = req.params;

    const currentUserId = new mongoose.Types.ObjectId(req.user._id.toString());

    // Validate User ID
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const targetUserId = new mongoose.Types.ObjectId(userId);

    // Prevent Pinning Own Account
    if (currentUserId.equals(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: "You cannot pin yourself",
      });
    }

    // Check Target User
    const targetUser = await User.exists({
      _id: targetUserId,
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Pin or Unpin Atomically
    const user = await User.findOneAndUpdate(
      {
        _id: currentUserId,

        "archivedChats.user": {
          $ne: targetUserId,
        },

        $or: [
          {
            "pinnedChats.user": targetUserId,
          },
          {
            $expr: {
              $lt: [
                {
                  $size: {
                    $ifNull: ["$pinnedChats", []],
                  },
                },
                MAX_PINNED_CHATS,
              ],
            },
          },
        ],
      },
      [
        {
          $set: {
            pinnedChats: {
              $let: {
                vars: {
                  chats: {
                    $ifNull: ["$pinnedChats", []],
                  },
                },

                in: {
                  $cond: [
                    {
                      $in: [
                        targetUserId,
                        {
                          $map: {
                            input: "$$chats",
                            as: "chat",
                            in: "$$chat.user",
                          },
                        },
                      ],
                    },

                    // UNPIN CHAT
                    {
                      $filter: {
                        input: "$$chats",
                        as: "chat",
                        cond: {
                          $ne: ["$$chat.user", targetUserId],
                        },
                      },
                    },

                    // PIN CHAT
                    {
                      $concatArrays: [
                        "$$chats",
                        [
                          {
                            _id: new mongoose.Types.ObjectId(),

                            user: targetUserId,

                            pinnedAt: new Date(),
                          },
                        ],
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      ],
      {
        returnDocument: "after",
        updatePipeline: true,
      },
    ).select("_id +pinnedChats");

    // Maximum Pin Limit
    if (!user) {
      const isArchived = await User.exists({
        _id: currentUserId,
        "archivedChats.user": targetUserId,
      });

      return res.status(409).json({
        success: false,
        message: isArchived
          ? "Unarchive this chat before pinning"
          : "You can pin only 3 chats",
      });
    }

    const pinnedChats = user.pinnedChats || [];

    // Check Current Pin Status
    const isPinned = pinnedChats.some(
      (chat) => chat.user.toString() === targetUserId.toString(),
    );

    const pinData = {
      userId: targetUserId,
      isPinned,
      pinnedChats,
    };

    // Private Socket.IO Update
    const io = req.app.get("io");

    if (io) {
      io.to(currentUserId.toString()).emit("chat_pinned", pinData);
    }

    return res.status(200).json({
      success: true,

      message: isPinned
        ? "Chat pinned successfully"
        : "Chat unpinned successfully",

      data: pinData,
    });
  } catch (error) {
    console.error("Pin Chat Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update pinned chat",
    });
  }
};

// ======================================
// GET ALL PINNED CHATS
// ======================================

const getPinnedChats = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select("_id +pinnedChats")
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const pinnedChats = (user.pinnedChats || []).sort(
      (a, b) => new Date(b.pinnedAt) - new Date(a.pinnedAt),
    );

    return res.status(200).json({
      success: true,
      count: pinnedChats.length,
      data: pinnedChats,
    });
  } catch (error) {
    console.error("Get Pinned Chats Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load pinned chats",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  togglePinChat,
  getPinnedChats,
};
