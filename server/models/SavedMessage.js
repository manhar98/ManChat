const mongoose = require("mongoose");

const MAX_FILE_SIZE = 10 * 1024 * 1024;

// SAVED FILE DETAILS
const attachmentSchema = new mongoose.Schema(
  {
    publicId: {
      type: String,
      required: true,
    },

    resourceType: {
      type: String,
      enum: ["image", "video", "raw"],
      required: true,
    },

    format: {
      type: String,
      required: true,
    },

    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },

    fileSize: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_FILE_SIZE,
    },

    mimeType: {
      type: String,
      required: true,
    },
  },
  {
    _id: false,
  },
);

// SAVED MESSAGE SCHEMA
const savedMessageSchema = new mongoose.Schema(
  {
    // OWNER OF SAVED MESSAGE
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    // TEXT OR CAPTION
    text: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: "",
      required: function () {
        return this.messageType === "text";
      },
    },

    // SAVED MESSAGE TYPE
    messageType: {
      type: String,
      enum: ["text", "image", "video", "document", "audio"],
      default: "text",
    },

    // FILE INFORMATION
    attachment: {
      type: attachmentSchema,
      default: null,
      required: function () {
        return this.messageType !== "text";
      },
    },

    // AUDIO OR VIDEO DURATION
    duration: {
      type: Number,
      default: 0,
      min: 0,
    },

    // PIN IMPORTANT SAVED ITEMS
    isPinned: {
      type: Boolean,
      default: false,
    },

    // Private file deletion status
    deletedAt: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,

    toJSON: {
      transform: (_doc, ret) => {
        if (ret.attachment) {
          delete ret.attachment.publicId;
        }

        delete ret.__v;

        return ret;
      },
    },
  },
);

// FAST OWNER-BASED SEARCH
savedMessageSchema.index({
  owner: 1,
  createdAt: -1,
});

// FILTER SAVED FILE TYPES
savedMessageSchema.index({
  owner: 1,
  messageType: 1,
  createdAt: -1,
});

// PINNED SAVED MESSAGES
savedMessageSchema.index({
  owner: 1,
  isPinned: -1,
  createdAt: -1,
});

module.exports = mongoose.model("SavedMessage", savedMessageSchema);
