const { queuePersonalNotification } = require("../services/personalMessageNotification");
const mongoose = require("mongoose");
const Message = require("../models/Message");
const User = require("../models/User");

const {
  getBlockedContactIds,
  hidePrivateContactInfo,
} = require("../utils/contactPrivacy");

// SEND MESSAGE
const sendMessage = async (req, res) => {
  try {
    const { receiverId, text, replyTo } = req.body;
    const senderId = req.user._id;

    if (!receiverId || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({
        success: false,
        message: "Receiver ID and message text are required",
      });
    }

    if (text.trim().length > 5000) {
      return res.status(400).json({
        success: false,
        message: "Message is too long",
      });
    }

    if (!mongoose.isValidObjectId(receiverId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid receiver ID",
      });
    }

    if (senderId.toString() === receiverId.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot send a message to yourself",
      });
    }

    const receiver = await User.findById(receiverId).select("_id");

    if (!receiver) {
      return res.status(404).json({
        success: false,
        message: "Receiver not found",
      });
    }

    // Validate reply message
    let replyMessage = null;

    if (replyTo != null) {
      if (!mongoose.isValidObjectId(replyTo)) {
        return res.status(400).json({
          success: false,
          message: "Invalid reply message ID",
        });
      }

      replyMessage = await Message.findOne({
        _id: replyTo,
        ...(req.body.mode === "normal" ? { attachment: null, $and: [{ $or: [{ messageType: "text" }, { messageType: { $exists: false } }] }] } : {}),
        deletedFor: { $ne: senderId },
        isDeletedForEveryone: { $ne: true },
        $or: [
          {
            sender: senderId,
            receiver: receiverId,
          },
          {
            sender: receiverId,
            receiver: senderId,
          },
        ],
      });

      if (!replyMessage) {
        return res.status(404).json({
          success: false,
          message: "Reply message not found in this conversation",
        });
      }
    }

    const newMessage = await Message.create({
      sender: senderId,
      receiver: receiverId,
      text: text.trim(),
      replyTo: replyMessage ? replyMessage._id : null,
      status: "sent",
    });
    queuePersonalNotification(newMessage);

    // A new plain message is already available in memory. No second DB read.
    // Replies still need separate visibility checks for sender and receiver.
    const io = req.app.get("io");
    let receiverMessage = newMessage;
    if (replyMessage) {
      const projection = "_id sender receiver text createdAt isDeletedForEveryone";
      const [, visibleToReceiver] = await Promise.all([
        newMessage.populate({ path: "replyTo", select: projection,
          match: { deletedFor: { $ne: senderId } } }),
        io ? Message.findById(newMessage._id).populate({
          path: "replyTo", select: projection,
          match: { deletedFor: { $ne: receiverId } },
        }) : Promise.resolve(null),
      ]);
      receiverMessage = visibleToReceiver;
    }
    if (io && receiverMessage) {
      io.to(receiverId.toString().toLowerCase()).emit("new_message", receiverMessage);
    }


    return res.status(201).json({
      success: true,
      message: "Message sent successfully",
      data: newMessage,
    });
  } catch (error) {
    console.error("Send Message Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to send message",
    });
  }
};

// GET CHAT MESSAGES
const getMessages = async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    if (currentUserId.toString() === userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation",
      });
    }

    const selectedUser = await User.findById(userId).select("_id");

    if (!selectedUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const messages = await Message.find({
      deletedFor: { $ne: currentUserId },
      $or: [
        { sender: currentUserId, receiver: userId },
        { sender: userId, receiver: currentUserId },
      ],
    })
      .select("+starredBy")
      .populate({
        path: "replyTo",
        select: "_id sender receiver text createdAt isDeletedForEveryone",
        match: { deletedFor: { $ne: currentUserId } },
      })
      .sort({ createdAt: 1 })
      .limit(100)
      .lean();

    // Never expose the private array of users who starred a message.
    const privateMessages = messages.map((message) => {
      const data = { ...message };
      const isStarred = !data.isDeletedForEveryone && (data.starredBy || []).some(
        (id) => id.toString() === currentUserId.toString()
      );
      delete data.starredBy;
      return { ...data, isStarred };
    });

    return res.status(200).json({
      success: true,
      totalMessages: privateMessages.length,
      messages: privateMessages,
    });
  } catch (error) {
    console.error("Get Messages Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch messages",
    });
  }
};

// MARK MESSAGE AS DELIVERED
const markDelivered = async (req, res) => {
  try {
    const { messageId } = req.body;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID",
      });
    }

    const message = await Message.findOneAndUpdate(
      {
  _id: messageId,
  receiver: currentUserId,
  status: "sent",
  deletedFor: { $ne: currentUserId },
  isDeletedForEveryone: { $ne: true },
},

      {
        $set: { status: "delivered" },
      },
      { new: true },
    );

    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message not found or already delivered",
      });
    }

    const io = req.app.get("io");

    if (io) {
      io.to(message.sender.toString()).emit("status_update", {
        messageId: message._id.toString(),
        status: "delivered",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Message delivered",
      data: message,
    });
  } catch (error) {
    console.error("Mark Delivered Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update delivery status",
    });
  }
};

// MARK MESSAGES AS SEEN
const markSeen = async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const messages = await Message.find({
      sender: userId,
      receiver: currentUserId,
      status: { $ne: "seen" },
      deletedFor: { $ne: currentUserId },
      isDeletedForEveryone: { $ne: true },
    }).select("_id sender").lean();

    if (messages.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No new messages to mark as seen",
      });
    }

    await Message.updateMany(
      {
  sender: userId,
  receiver: currentUserId,
  status: { $ne: "seen" },
  deletedFor: { $ne: currentUserId },
  isDeletedForEveryone: { $ne: true },
},
      {
        $set: {
          status: "seen",
          isRead: true,
          readAt: new Date(),
        },
      },
    );

    const io = req.app.get("io");

    if (io) {
      messages.forEach((message) => {
        io.to(message.sender.toString()).emit("status_update", {
          messageId: message._id.toString(),
          status: "seen",
        });
      });
    }

    return res.status(200).json({
      success: true,
      message: "Messages marked as seen",
    });
  } catch (error) {
    console.error("Mark Seen Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update seen status",
    });
  }
};

// GET RECENT CHAT LIST
const getRecentChats = async (req, res) => {
  try {
    const currentUserId = new mongoose.Types.ObjectId(req.user._id.toString());

    const chats = await Message.aggregate([
      {
        $match: {
          deletedFor: { $ne: currentUserId },
          $or: [{ sender: currentUserId }, { receiver: currentUserId }],
        },
      },

      {
        $sort: { createdAt: -1, _id: -1 },
      },

      {
        $addFields: {
          otherUser: {
            $cond: [
              { $eq: ["$sender", currentUserId] },
              "$receiver",
              "$sender",
            ],
          },
        },
      },

      {
        $group: {
          _id: "$otherUser",
          lastMessage: { $first: "$text" },
          lastMessageTime: { $first: "$createdAt" },
          lastMessageSender: { $first: "$sender" },
          lastMessageStatus: { $first: "$status" },

          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$receiver", currentUserId] },
                    { $ne: ["$status", "seen"] },
                    { $ne: [{ $ifNull: ["$isDeletedForEveryone", false] }, true] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },

      {
        $lookup: {
          from: User.collection.name,
          localField: "_id",
          foreignField: "_id",
          as: "user",
        },
      },

      {
        $unwind: "$user",
      },

      {
        $project: {
          _id: 1,
          name: "$user.name",
          phone: "$user.phone",
          profilePicture: "$user.profilePicture",
          lastSeen: "$user.lastSeen",
          lastMessage: 1,
          lastMessageTime: 1,
          lastMessageSender: 1,
          lastMessageStatus: 1,
          unreadCount: 1,
        },
      },

      {
        $sort: { lastMessageTime: -1, _id: -1 },
      },
    ]);

    const onlineUsers = req.app.get("onlineUsers");
    const blockedIds = await getBlockedContactIds(currentUserId);

    const {rows,contacts} = await require("../services/personalChatActions").expand(chats,currentUserId,User);
    res.set("Cache-Control","private, no-store");
    const recentChats = rows.map((chat) =>
      hidePrivateContactInfo(
        {
          ...chat,
          isOnline: Boolean(onlineUsers?.has(chat._id.toString())),
        },
        blockedIds
      )
    );

    return res.status(200).json({
      success: true,
      totalChats: recentChats.length,
      contacts,
      chats: recentChats,
    });
  } catch (error) {
    console.error("Recent Chats Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch recent chats",
    });
  }
};

// DELETE MESSAGE FOR ME
const deleteForMe = async (req, res) => {
  try {
    const { messageId } = req.params;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID",
      });
    }

    const message = await Message.findOneAndUpdate(
      {
        _id: messageId,
        $or: [{ sender: currentUserId }, { receiver: currentUserId }],
      },
      {
        $addToSet: {
          deletedFor: currentUserId,
        },
      },
      { new: true },
    );

    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message not found",
      });
    }

    const io = req.app.get("io");

    if (io) {
      io.to(currentUserId.toString()).emit("message_deleted", {
        messageId: message._id.toString(),
        deleteType: "me",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Message deleted for you",
    });
  } catch (error) {
    console.error("Delete For Me Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete message",
    });
  }
};

// DELETE MESSAGE FOR EVERYONE
const deleteForEveryone = async (req, res) => {
  try {
    const { messageId } = req.params;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID",
      });
    }

    const message = await Message.findOneAndUpdate(
      {
        _id: messageId,
        sender: currentUserId,
        isDeletedForEveryone: { $ne: true },
        deletedFor: { $ne: currentUserId },
      },
      {
        $set: {
          text: "This message was deleted",
          isDeletedForEveryone: true,
          deletedAt: new Date(),
          replyTo: null,
        },
      },
      { new: true },
    );

    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message unavailable or permission denied",
      });
    }

    const io = req.app.get("io");

    if (io) {
      const deleteData = {
        messageId: message._id.toString(),
        deleteType: "everyone",
        text: "This message was deleted",
        isDeletedForEveryone: true,
      };

      io.to(message.sender.toString()).emit("message_deleted", deleteData);

      io.to(message.receiver.toString()).emit("message_deleted", deleteData);
    }

    return res.status(200).json({
      success: true,
      message: "Message deleted for everyone",
    });
  } catch (error) {
    console.error("Delete For Everyone Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete message",
    });
  }
};

// FORWARD TEXT MESSAGE
const forwardMessage = async (req, res) => {
  try {
    const { messageId, receiverId } = req.body;
    const senderId = req.user._id;

    if (!mongoose.isValidObjectId(messageId) || !mongoose.isValidObjectId(receiverId)) {
      return res.status(400).json({ success: false, message: "Invalid message or receiver ID" });
    }
    if (senderId.toString() === receiverId.toString().toLowerCase()) {
      return res.status(400).json({ success: false, message: "You cannot forward a message to yourself" });
    }

    const original = await Message.findOne({
      _id: messageId,
      deletedFor: { $ne: senderId },
      isDeletedForEveryone: { $ne: true },
      $or: [{ sender: senderId }, { receiver: senderId }],
    });
    if (!original) {
      return res.status(404).json({ success: false, message: "Message not found or access denied" });
    }
    if ((original.messageType && original.messageType !== "text") || original.attachment) {
      return res.status(400).json({ success: false, message: "Only text messages can be forwarded" });
    }
    const receiver = await User.findById(receiverId).select("_id");
    if (!receiver) {
      return res.status(404).json({ success: false, message: "Receiver not found" });
    }

    // Forward as a new message; never copy stars, reactions, or original reply.
    const newMessage = await Message.create({
      sender: senderId,
      receiver: receiver._id,
      text: original.text,
      messageType: "text",
      isForwarded: true,
      replyTo: null,
      status: "sent",
    });
    queuePersonalNotification(newMessage);
    const io = req.app.get("io");
    if (io) io.to(receiver._id.toString()).emit("new_message", newMessage);
    return res.status(201).json({ success: true, message: "Message forwarded successfully", data: newMessage });
  } catch (error) {
    console.error("Forward Message Error:", error);
    return res.status(500).json({ success: false, message: "Failed to forward message" });
  }
};

module.exports = {
  sendMessage,
  getMessages,
  markDelivered,
  markSeen,
  getRecentChats,
  deleteForMe,
  deleteForEveryone,
  forwardMessage,
};
