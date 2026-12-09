
const mongoose = require("mongoose");
const crypto = require("crypto");

// Generate Secure 6 Digit OTP
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

const otpSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: true,
      index: true,
    },

    otp: {
      type: String,
      required: true,
    },

    purpose: {
      type: String,
      enum: ["register", "reset-password"],
      required: true,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    verificationGrantHash: { type: String, select: false },

    isVerified: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Automatically delete expired OTP documents
otpSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

const OTP = mongoose.model("OTP", otpSchema);

module.exports = {
  OTP,
  generateOTP,
};
