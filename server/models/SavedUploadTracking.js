const mongoose = require("mongoose");

const savedUploadTrackingSchema = new mongoose.Schema(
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

    status: {
      type: String,
      enum: [
        "prepared",
        "uploading",
        "uploaded",
        "committed",
        "recovery_pending",
      ],
      default: "prepared",
    },

    savedMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SavedMessage",
      default: null,
    },

    leaseToken: {
      type: String,
      required: true,
      select: false,
    },

    leaseUntil: {
      type: Date,
      required: true,
    },

    fileSize: {
      type: Number,
      required: true,
      min: 1,
      max: 10 * 1024 * 1024,
    },

    providerCompletedAt: {
      type: Date,
      default: null,
    },

    deletionFencedAt: {
      type: Date,
      default: null,
    },

    cleanupCompletedAt: {
      type: Date,
      default: null,
    },

    cleanupReason: {
      type: String,
      enum: [
        "failed_upload",
        "user_deleted",
        null,
      ],
      default: null,
    },

    cleanupProviderResult: {
      type: String,
      enum: [
        "ok",
        "not found",
        null,
      ],
      default: null,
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

savedUploadTrackingSchema.index(
  { publicId: 1, resourceType: 1 },
  { unique: true }
);

savedUploadTrackingSchema.index({
  status: 1,
  leaseUntil: 1,
});

// Keep asset ownership tracking until
// verified media cleanup is completed.
savedUploadTrackingSchema.index({
  completedAt: 1,
});

module.exports = mongoose.model(
  "SavedUploadTracking",
  savedUploadTrackingSchema
);
