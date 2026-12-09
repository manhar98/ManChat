const mongoose = require("mongoose");
const Message = require("../models/Message");

// Message Edit Time Limit
const EDIT_TIME_LIMIT = 15 * 60 * 1000;

// EDIT MESSAGE
const editMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { text } = req.body;
    const userId = req.user._id;

    // Validate Message ID
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID",
      });
    }

    // Validate Message Text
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

    // Find Message
    const message = await Message.findOne({
      _id: messageId,
      sender: userId,
      isDeletedForEveryone: { $ne: true },
      deletedFor: { $ne: userId },
    });

    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message not found or access denied",
      });
    }

    // Only Text Messages Can Be Edited
    if (
      message.messageType &&
      message.messageType !== "text"
    ) {
      return res.status(400).json({
        success: false,
        message: "Only text messages can be edited",
      });
    }

    // Check 15 Minute Time Limit
    const editedAt = new Date();

    const cutoff = new Date(
      editedAt.getTime() - EDIT_TIME_LIMIT
    );

    if (
      !message.createdAt ||
      message.createdAt < cutoff
    ) {
      return res.status(403).json({
        success: false,
        message: "Message edit time has expired",
      });
    }

    // Check If Text Has Changed
    if (message.text === text.trim()) {
      return res.status(200).json({
        success: true,
        message: "No changes made",
        data: message,
      });
    }

    // Update Message in MongoDB
    const updatedMessage =
      await Message.findOneAndUpdate(
        {
          _id: messageId,
          sender: userId,
          isDeletedForEveryone: { $ne: true },
          deletedFor: { $ne: userId },
          createdAt: { $gte: cutoff },
          $or: [
            { messageType: "text" },
            { messageType: { $exists: false } },
          ],
        },
        {
          $set: {
            text: text.trim(),
            isEdited: true,
            editedAt: editedAt,
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );

    if (!updatedMessage) {
      return res.status(409).json({
        success: false,
        message: "Message can no longer be edited",
      });
    }

    // Real-time Socket.IO Update
    const io = req.app.get("io");

    const editData = {
      messageId: updatedMessage._id,
      text: updatedMessage.text,
      isEdited: updatedMessage.isEdited,
      editedAt: updatedMessage.editedAt,
    };

    if (io) {
      io.to(updatedMessage.sender.toString())
        .to(updatedMessage.receiver.toString())
        .emit("message_edited", editData);
    }

    // Success Response
    return res.status(200).json({
      success: true,
      message: "Message edited successfully",
      data: updatedMessage,
    });

  } catch (error) {
    console.error("Edit Message Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to edit message",
    });
  }
};

module.exports = {
  editMessage,
};