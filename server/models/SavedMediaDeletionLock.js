const mongoose = require("mongoose");

const savedMediaDeletionLockSchema =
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

      lockToken: {
        type: String,
        required: true,
      },

      lockedUntil: {
        type: Date,
        required: true,
      },
    },
    {
      timestamps: true,
      versionKey: false,
    }
  );

savedMediaDeletionLockSchema.index(
  {
    publicId: 1,
    resourceType: 1,
  },
  {
    unique: true,
  }
);

savedMediaDeletionLockSchema.index({
  lockedUntil: 1,
});

module.exports = mongoose.model(
  "SavedMediaDeletionLock",
  savedMediaDeletionLockSchema
);
