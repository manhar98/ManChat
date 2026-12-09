const mongoose = require("mongoose");

// GROUP MESSAGE SCHEMA
const groupMessageSchema = new mongoose.Schema(
  {
    // Group ID
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Group",
      required: true,
    },

    // Message Sender
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Message Text
    text: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: "",
    },

    // Message Type
    messageType: {
      type: String,
      enum: [
        "text",
        "image",
        "video",
        "audio",
        "document",
        "system",
      ],
      default: "text",
    },

    // MEDIA ATTACHMENT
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
        {
          _id: false,
        }
      ),
      default: null,
    },

    // VOICE MESSAGE
    isVoiceMessage: {
      type: Boolean,
      default: false,
    },

    duration: {
      type: Number,
      default: 0,
      min: 0,
    },

    // REPLY MESSAGE
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "GroupMessage",
      default: null,
    },

    // FORWARDED MESSAGE
    isForwarded: {
      type: Boolean,
      default: false,
    },

    // EMOJI REACTIONS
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

        reactedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    // MESSAGE EDIT
    isEdited: {
      type: Boolean,
      default: false,
    },

    editedAt: {
      type: Date,
      default: null,
    },

    // DELIVERED STATUS
    deliveredTo: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },

        deliveredAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    // SEEN STATUS
    seenBy: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },

        seenAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    // DELETE FOR ME
    deletedFor: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    // DELETE FOR EVERYONE
    isDeletedForEveryone: {
      type: Boolean,
      default: false,
    },

    deletedAt: {
      type: Date,
      default: null,
    },

    // STARRED MESSAGE
    starredBy: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      ],
      default: [],
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

// DATABASE INDEXES
groupMessageSchema.index({
  group: 1,
  createdAt: -1,
  _id: -1,
});

groupMessageSchema.index({
  sender: 1,
  createdAt: -1,
});

module.exports = mongoose.model(
  "GroupMessage",
  groupMessageSchema
);