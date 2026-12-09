const mongoose = require("mongoose");
const Message = require("../models/Message");

// Read-only context around a search result, scoped to the authenticated chat.
const getSearchContext = async (req, res) => {
  try {
    const { userId, messageId } = req.params;
    const currentUserId = req.user._id;
    if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(messageId) || String(currentUserId) === String(userId)) {
      return res.status(400).json({ success: false, message: "Invalid conversation or message ID" });
    }
    const filter = {
      isDeletedForEveryone: { $ne: true },
      deletedFor: { $ne: currentUserId },
      $or: [
        { sender: currentUserId, receiver: userId },
        { sender: userId, receiver: currentUserId },
      ],
    };
    const fields = "_id sender receiver text messageType attachment.fileName createdAt isEdited";
    const target = await Message.findOne({ ...filter, _id: messageId }).select(fields).lean();
    if (!target || !target.createdAt) {
      return res.status(404).json({ success: false, message: "Message not found or access denied" });
    }
    const side = op => ({ $or: [
      { createdAt: { [op]: target.createdAt } },
      { createdAt: target.createdAt, _id: { [op]: target._id } },
    ] });
    const [before, after] = await Promise.all([
      Message.find({ $and: [filter, side("$lt")] }).select(fields).sort({ createdAt: -1, _id: -1 }).limit(10).lean(),
      Message.find({ $and: [filter, side("$gt")] }).select(fields).sort({ createdAt: 1, _id: 1 }).limit(10).lean(),
    ]);
    return res.status(200).json({ success: true, data: [...before.reverse(), target, ...after] });
  } catch (error) {
    console.error("Search Context Error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load message context" });
  }
};
module.exports = { getSearchContext };
