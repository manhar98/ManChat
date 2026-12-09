const mongoose = require("mongoose");
const Message = require("../models/Message");

const {
  getBlockedContactIds,
  hidePrivateContactInfo,
} = require("../utils/contactPrivacy");

// STAR OR UNSTAR MESSAGE
const toggleStarMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const userId = new mongoose.Types.ObjectId(req.user._id.toString());

    if (!mongoose.isValidObjectId(messageId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid message ID" });
    }

    // Atomic toggle: each user changes only their own star.
    const message = await Message.findOneAndUpdate(
      {
        _id: messageId,
        isDeletedForEveryone: { $ne: true },
        deletedFor: { $ne: userId },
        $or: [{ sender: userId }, { receiver: userId }],
      },
      [
        {
          $set: {
            starredBy: {
              $let: {
                vars: { users: { $ifNull: ["$starredBy", []] } },
                in: {
                  $cond: [
                    { $in: [userId, "$$users"] },
                    {
                      $filter: {
                        input: "$$users",
                        as: "starUser",
                        cond: { $ne: ["$$starUser", userId] },
                      },
                    },
                    { $concatArrays: ["$$users", [userId]] },
                  ],
                },
              },
            },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true },
    ).select("+starredBy");

    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message not found or access denied",
      });
    }

    const isStarred = (message.starredBy || []).some(
      (id) => id.toString() === userId.toString(),
    );
    const starData = { messageId: message._id, isStarred };

    // Send only to this account's authenticated sockets.
    const io = req.app.get("io");
    if (io) io.to(userId.toString()).emit("message_starred", starData);

    return res.status(200).json({
      success: true,
      message: isStarred
        ? "Message starred successfully"
        : "Message unstarred successfully",
      data: starData,
    });
  } catch (error) {
    console.error("Star Message Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to update starred message" });
  }
};

// GET ALL STARRED MESSAGES (only current user)
const getStarredMessages = async (req, res) => {
  try {
    const userId = req.user._id;
    const messages = await Message.find({
      starredBy: userId,
      isDeletedForEveryone: { $ne: true },
      deletedFor: { $ne: userId },
      $or: [{ sender: userId }, { receiver: userId }],
    })
      .select("-starredBy")
      .populate("sender", "name phone profilePicture")
      .populate("receiver", "name phone profilePicture")
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    const blockedIds = await getBlockedContactIds(userId);

    const starredMessages = messages.map((message) => {
      const { starredBy, ...data } = message;
      return {
        ...data,
        sender: hidePrivateContactInfo(data.sender, blockedIds),
        receiver: hidePrivateContactInfo(data.receiver, blockedIds),
        isStarred: true,
      };
    });
    return res.status(200).json({
      success: true,
      count: starredMessages.length,
      data: starredMessages,
    });
  } catch (error) {
    console.error("Get Starred Messages Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to load starred messages" });
  }
};

module.exports = { toggleStarMessage, getStarredMessages };
