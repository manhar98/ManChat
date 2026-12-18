const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    poll5: { type: mongoose.Schema.Types.Mixed, select: false },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["sent", "delivered", "seen"],
      default: "sent",
    },
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    isDeletedForEveryone: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    isForwarded: { type: Boolean, default: false },
    messageType: {
      type: String,
      enum: ["text", "image", "video", "document", "audio"],
      default: "text",
    },
    attachment: {
      type: new mongoose.Schema(
        {
          publicId: String,
          resourceType: String,
          format: String,
          fileName: String,
          fileSize: Number,
          mimeType: String,
        },
        { _id: false }
      ),
      default: null,
    },
    isVoiceMessage: { type: Boolean, default: false },
    duration: { type: Number, default: 0, min: 0 },
    reactions: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        emoji: {
          type: String,
          enum: ["👍", "❤️", "😂", "😮", "😢", "🙏"],
          required: true,
        },
        reactedAt: { type: Date, default: Date.now },
      },
    ],
    isEdited: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    // Private per-user stars. Never expose the array to clients.
    starredBy: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.starredBy;
        return ret;
      },
    },
  }
);

messageSchema.index({ sender: 1, receiver: 1, createdAt: -1 });
messageSchema.index({ receiver: 1, sender: 1, createdAt: -1 });
messageSchema.index({ starredBy: 1, createdAt: -1 });

module.exports = mongoose.model("Message", messageSchema);
