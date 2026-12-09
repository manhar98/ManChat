const mongoose = require("mongoose");
const User = require("../models/User");

// ======================================
// ARCHIVE OR UNARCHIVE CHAT
// ======================================

const toggleArchiveChat = async (req, res) => {
  try {
    const { userId } = req.params;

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

    // Prevent Archiving Own Account
    if (currentUserId.equals(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: "You cannot archive yourself",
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

    // Archive or Unarchive Atomically
    const user = await User.findOneAndUpdate(
      {
        _id: currentUserId,
      },
      [
        {
          $set: {
            archivedChats: {
              $let: {
                vars: {
                  chats: {
                    $ifNull: ["$archivedChats", []],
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

                    // UNARCHIVE CHAT
                    {
                      $filter: {
                        input: "$$chats",
                        as: "chat",
                        cond: {
                          $ne: [
                            "$$chat.user",
                            targetUserId,
                          ],
                        },
                      },
                    },

                    // ARCHIVE CHAT
                    {
                      $concatArrays: [
                        "$$chats",
                        [
                          {
                            _id:
                              new mongoose.Types.ObjectId(),

                            user: targetUserId,

                            archivedAt: new Date(),
                          },
                        ],
                      ],
                    },
                  ],
                },
              },
            },

            // Remove Chat From Pinned List
            pinnedChats: {
              $filter: {
                input: {
                  $ifNull: ["$pinnedChats", []],
                },

                as: "chat",

                cond: {
                  $ne: [
                    "$$chat.user",
                    targetUserId,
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
      }
    ).select("_id +archivedChats +pinnedChats");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found",
      });
    }

    const archivedChats = user.archivedChats || [];
    const pinnedChats = user.pinnedChats || [];

    // Check Archive Status
    const isArchived = archivedChats.some(
      (chat) =>
        chat.user.toString() ===
        targetUserId.toString()
    );

    const archiveData = {
      userId: targetUserId,
      isArchived,
      archivedChats,
      pinnedChats,
    };

    // Private Real-time Socket.IO Update
    const io = req.app.get("io");

    if (io) {
      io.to(currentUserId.toString()).emit(
        "chat_archived",
        archiveData
      );
    }

    return res.status(200).json({
      success: true,

      message: isArchived
        ? "Chat archived successfully"
        : "Chat unarchived successfully",

      data: archiveData,
    });

  } catch (error) {
    console.error("Archive Chat Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update archived chat",
    });
  }
};

// ======================================
// GET ALL ARCHIVED CHATS
// ======================================

const getArchivedChats = async (req, res) => {
  try {
    const user = await User.findById(
      req.user._id
    )
      .select("_id +archivedChats")
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const archivedChats = (
      user.archivedChats || []
    ).sort(
      (a, b) =>
        new Date(b.archivedAt) -
        new Date(a.archivedAt)
    );

    return res.status(200).json({
      success: true,

      count: archivedChats.length,

      data: archivedChats,
    });

  } catch (error) {
    console.error(
      "Get Archived Chats Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to load archived chats",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  toggleArchiveChat,
  getArchivedChats,
};