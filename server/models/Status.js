const mongoose = require("mongoose");

// STATUS VIEWER SCHEMA
const statusViewerSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    viewedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    _id: false,
  }
);

// STATUS SCHEMA
const statusSchema = new mongoose.Schema(
  {
    // STATUS OWNER
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // STATUS TYPE
    statusType: {
      type: String,
      enum: ["text", "image", "video"],
      required: true,
    },

    // STATUS TEXT OR CAPTION
    text: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    // BACKGROUND COLOR
    backgroundColor: {
      type: String,
      default: "#075e54",
      match: /^#[0-9a-fA-F]{6}$/,
    },

    // TEXT COLOR
    textColor: {
      type: String,
      default: "#ffffff",
      match: /^#[0-9a-fA-F]{6}$/,
    },

    // FONT STYLE
    fontStyle: {
      type: String,
      enum: [
        "normal",
        "bold",
        "italic",
        "serif",
        "monospace",
      ],
      default: "normal",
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

    // VIDEO DURATION
    duration: {
      type: Number,
      default: 0,
      min: 0,
      max: 30,
    },

    // STATUS VIEWERS
    viewers: {
      type: [statusViewerSchema],
      default: [],
    },

    // STATUS PRIVACY
    privacy: {
      type: String,
      enum: [
        "contacts",
        "except",
        "only",
      ],
      default: "contacts",
    },

    // EXCLUDED USERS
    excludedUsers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    // ALLOWED USERS
    allowedUsers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    // STATUS EXPIRY - 24 HOURS
    expiresAt: {
      type: Date,
      default: () =>
        new Date(
          Date.now() + 24 * 60 * 60 * 1000
        ),
      required: true,
    },

    // STATUS DELETE
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// DATABASE INDEXES
statusSchema.index({
  user: 1,
  createdAt: -1,
});

statusSchema.index({
  expiresAt: 1,
  isDeleted: 1,
});

// EXPORT MODEL
module.exports = mongoose.model(
  "Status",
  statusSchema
);