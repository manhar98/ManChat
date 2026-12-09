const mongoose = require("mongoose");

// GROUP MEMBER SCHEMA
const groupMemberSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    role: {
      type: String,
      enum: ["admin", "member"],
      default: "member",
    },

    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    _id: false,
  },
);

// GROUP SCHEMA
const groupSchema = new mongoose.Schema(
  {
    // Group Name
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },

    // Group Description
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    // Group Photo
    groupPhoto: {
      type: String,
      default: "",
    },

    groupPhotoPublicId: {
      type: String,
      default: "",
    },
    groupPhotoFormat: {
      type: String,
      default: "",
    },

    // Group Creator
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Group Members
    members: {
      type: [groupMemberSchema],
      default: [],
    },

    // Group Settings
    settings: {
      onlyAdminsCanSend: {
        type: Boolean,
        default: false,
      },

      onlyAdminsCanEdit: {
        type: Boolean,
        default: true,
      },

      onlyAdminsCanAddMembers: {
        type: Boolean,
        default: true,
      },
    },

    // Group Status
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

// Database Index
groupSchema.index({
  "members.user": 1,
  updatedAt: -1,
});

module.exports = mongoose.model("Group", groupSchema);
