const mongoose = require("mongoose");
const Message = require("../models/Message");

// Allowed Emoji Reactions
const allowedEmojis = [
  "👍",
  "❤️",
  "😂",
  "😮",
  "😢",
  "🙏",
];

// ADD, UPDATE OR REMOVE REACTION
const reactToMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;

    const userId = new mongoose.Types.ObjectId(
      req.user._id.toString()
    );

    // Validate Message ID
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID",
      });
    }

    // Validate Emoji
    if (!allowedEmojis.includes(emoji)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emoji reaction",
      });
    }

    // Update Reaction Atomically
    const message = await Message.findOneAndUpdate(
      {
        _id: messageId,

        isDeletedForEveryone: { $ne: true },

        deletedFor: { $ne: userId },

        $or: [
          { sender: userId },
          { receiver: userId },
        ],
      },
      [
        {
          $set: {
            reactions: {
              $let: {
                vars: {
                  existing: {
                    $ifNull: ["$reactions", []],
                  },
                },

                in: {
                  $let: {
                    vars: {
                      otherReactions: {
                        $filter: {
                          input: "$$existing",
                          as: "reaction",
                          cond: {
                            $ne: [
                              "$$reaction.user",
                              userId,
                            ],
                          },
                        },
                      },

                      sameReaction: {
                        $filter: {
                          input: "$$existing",
                          as: "reaction",
                          cond: {
                            $and: [
                              {
                                $eq: [
                                  "$$reaction.user",
                                  userId,
                                ],
                              },
                              {
                                $eq: [
                                  "$$reaction.emoji",
                                  emoji,
                                ],
                              },
                            ],
                          },
                        },
                      },
                    },

                    in: {
                      $cond: [
                        {
                          $gt: [
                            { $size: "$$sameReaction" },
                            0,
                          ],
                        },

                        // Remove Same Reaction
                        "$$otherReactions",

                        // Add or Change Reaction
                        {
                          $concatArrays: [
                            "$$otherReactions",
                            [
                              {
                                _id: new mongoose.Types.ObjectId(),
                                user: userId,
                                emoji: emoji,
                                reactedAt: new Date(),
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
          },
        },
      ],
      {
        returnDocument: "after",
        updatePipeline: true,
      }
    );

    // Message Not Found
    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message not found or access denied",
      });
    }

    const reactionData = {
      messageId: message._id,
      reactions: message.reactions,
    };

    // Real-time Socket.IO Update
    const io = req.app.get("io");

    if (io) {
      io.to(message.sender.toString())
        .to(message.receiver.toString())
        .emit("message_reaction", reactionData);
    }

    // Success Response
    return res.status(200).json({
      success: true,
      message: "Reaction updated successfully",
      data: reactionData,
    });

  } catch (error) {
    console.error("Reaction Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update reaction",
    });
  }
};

module.exports = {
  reactToMessage,
};