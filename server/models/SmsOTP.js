"use strict";

const mongoose = require("mongoose");

const smsOTPSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },

    phone: {
      type: String,
      required: true,
      index: true,
    },

    purpose: {
      type: String,
      enum: ["register", "reset-password"],
      required: true,
    },

    challengeId: {
      type: String,
      required: true,
    },

    providerRequestId: {
      type: String,
      select: false,
    },

    state: {
      type: String,
      enum: [
        "sending",
        "pending",
        "verifying",
        "verified",
        "failed",
        "consumed",
      ],
      default: "sending",
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },

    nextSendAt: {
      type: Date,
      required: true,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    verificationGrantHash: {
      type: String,
      select: false,
    },

    isVerified: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: "smsotpchallenges",
  },
);

// Automatically remove expired challenges

smsOTPSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("SmsOTP", smsOTPSchema);
