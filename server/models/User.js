const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
    profilePicture: {
      type: String,
      default: "",
    },
    profilePicturePublicId: {
      type: String,
      default: "",
    },
    about: {
      type: String,
      default: "Hey there! I am using Man Chat.",
    },
    isPhoneVerified: {
      type: Boolean,
      default: false,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    lastSeen: {
      type: Date,
      default: null,
    },
    sessionVersion: { type: Number, default: 0, min: 0 },
    isBlocked: {
      type: Boolean,
      default: false,
    },

    // PINNED CHATS
    pinnedChats: {
      type: [
        {
          user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },

          pinnedAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],
      default: [],
      select: false,
    },

    // ARCHIVED CHATS
    archivedChats: {
      type: [
        {
          user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },

          archivedAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],

      default: [],
      select: false,
    },

    // MUTED CHATS
    mutedChats: {
      type: [
        {
          user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },

          mutedUntil: {
            type: Date,
            default: null,
          },

          isPermanent: {
            type: Boolean,
            default: false,
          },

          mutedAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],

      default: [],
      select: false,
    },

    // BLOCKED CONTACTS
    blockedUsers: {
      type: [
        {
          user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },

          blockedAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],

      default: [],
      select: false,
    },
  },
  {
    timestamps: true,
  },
);

const User = mongoose.model("User", userSchema);

module.exports = User;
