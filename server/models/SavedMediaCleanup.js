const mongoose = require("mongoose");

const savedMediaCleanupSchema =
  new mongoose.Schema(
    {
      publicId: {
        type: String,
        required: true,
        immutable: true,
        maxlength: 500,
      },

      resourceType: {
        type: String,
        enum: ["image", "video", "raw"],
        required: true,
        immutable: true,
      },

      owner: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
      },

      reason: {
        type: String,
        enum: [
          "upload_failed",
          "database_save_failed",
          "quota_rejected",
          "manual_cleanup",
        ],
        required: true,
      },

      status: {
        type: String,
        enum: [
          "pending",
          "processing",
          "completed",
          "protected",
          "failed",
        ],
        default: "pending",
      },

      attempts: {
        type: Number,
        default: 0,
        min: 0,
      },

      nextRetryAt: {
        type: Date,
        default: Date.now,
      },

      lockedUntil: {
        type: Date,
        default: null,
      },

      lockToken: {
        type: String,
        default: null,
      },

      lastError: {
        type: String,
        default: "",
        maxlength: 200,
      },

      completedAt: {
        type: Date,
        default: null,
      },
    },
    {
      timestamps: true,
      versionKey: false,
    }
  );

// Prevent duplicate cleanup jobs
savedMediaCleanupSchema.index(
  {
    publicId: 1,
    resourceType: 1,
  },
  {
    unique: true,
  }
);

// Worker lookup index
savedMediaCleanupSchema.index({
  status: 1,
  nextRetryAt: 1,
  lockedUntil: 1,
});

// Automatically remove completed jobs
// after 30 days
savedMediaCleanupSchema.index(
  {
    completedAt: 1,
  },
  {
    expireAfterSeconds: 30 * 24 * 60 * 60,
  }
);

module.exports = mongoose.model(
  "SavedMediaCleanup",
  savedMediaCleanupSchema
);