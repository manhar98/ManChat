const mongoose = require("mongoose");

// CALL DATABASE SCHEMA
const callSchema = new mongoose.Schema(
  {
    // CALLER
    caller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // RECEIVER
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // CALL TYPE
    callType: {
      type: String,
      enum: ["voice", "video"],
      default: "voice",
    },

    // CALL STATUS
    status: {
      type: String,
      enum: [
        "ringing",
        "accepted",
        "rejected",
        "missed",
        "busy",
        "cancelled",
        "completed",
        "failed",
      ],
      default: "ringing",
    },

    // CALL START TIME
    startedAt: {
      type: Date,
      default: Date.now,
    },

    // CALL ACCEPT TIME
    acceptedAt: {
      type: Date,
      default: null,
    },

    // CALL END TIME
    endedAt: {
      type: Date,
      default: null,
    },

    // CALL DURATION IN SECONDS
    duration: {
      type: Number,
      default: 0,
      min: 0,
    },

    // CALL ENDED BY
    endedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    // CALL END REASON
    endReason: {
      type: String,
      enum: [
        "normal",
        "rejected",
        "busy",
        "no_answer",
        "cancelled",
        "disconnected",
        "network_error",
        "permission_denied",
        "blocked",
        null,
      ],
      default: null,
    },

    // DELETE CALL HISTORY FOR ME
    deletedFor: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
  },
  {
    timestamps: true,
  }
);

// DATABASE INDEXES
callSchema.index({
  caller: 1,
  createdAt: -1,
});

callSchema.index({
  receiver: 1,
  createdAt: -1,
});

callSchema.index({
  status: 1,
  startedAt: 1,
});

// EXPORT CALL MODEL
module.exports = mongoose.model(
  "Call",
  callSchema
);