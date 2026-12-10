
"use strict";

const {
  randomBytes,
  createHash,
} = require("node:crypto");

const SmsOTP = require("../models/SmsOTP");
const { reserveSmsQuota } = require("../services/smsQuotaService");

const {
  sendSMSOTP,
  verifySMSOTP,
} = require("../services/smsService");

// OTP CONFIGURATION

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const GRANT_EXPIRY_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

// VALIDATION

const validPhone = (phone) =>
  typeof phone === "string" &&
  /^[6-9]\d{9}$/.test(phone);

const validPurpose = (purpose) =>
  ["register", "reset-password"].includes(
    purpose
  );

const validOTP = (otp) =>
  typeof otp === "string" &&
  /^\d{6}$/.test(otp);

// GENERATE UNIQUE DATABASE ID

function challengeKey(phone, purpose) {
  return createHash("sha256")
    .update(`${phone}:${purpose}`)
    .digest("hex");
}

// GENERATE TOKEN HASH

function hashToken(token) {
  return createHash("sha256")
    .update(token, "ascii")
    .digest("hex");
}

// SEND REAL SMS OTP

const sendOTP = async (req, res) => {
  res.set("Cache-Control", "no-store");

  const { phone, purpose } = req.body || {};

  if (!validPhone(phone)) {
    return res.status(400).json({
      success: false,
      message:
        "Enter a valid 10 digit mobile number",
    });
  }

  if (!validPurpose(purpose)) {
    return res.status(400).json({
      success: false,
      message: "Invalid OTP purpose",
    });
  }

  const now = new Date();

  const id = challengeKey(phone, purpose);

  const challengeId =
    randomBytes(32).toString("hex");

  try {
    // ATOMIC RESEND COOLDOWN

    try {
      await SmsOTP.findOneAndUpdate(
        {
          _id: id,

          $or: [
            {
              nextSendAt: { $lte: now },
            },
            {
              nextSendAt: {
                $exists: false,
              },
            },
          ],
        },
        {
          $set: {
            phone,
            purpose,
            challengeId,

            state: "sending",
            attempts: 0,
            isVerified: false,

            nextSendAt: new Date(
              Date.now() +
                RESEND_COOLDOWN_MS
            ),

            expiresAt: new Date(
              Date.now() + OTP_EXPIRY_MS
            ),
          },

          $unset: {
            providerRequestId: 1,
            verificationGrantHash: 1,
          },
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
        }
      );
    } catch (error) {
      if (error.code === 11000) {
        res.set("Retry-After", "60");

        return res.status(429).json({
          success: false,
          message:
            "Please wait before requesting another OTP",
        });
      }

      throw error;
    }

    // DAILY SMS QUOTA: reserve before contacting the SMS provider.
    const quota = await reserveSmsQuota({ phone, ip: req.ip });
    if (!quota.allowed) {
      await SmsOTP.updateOne(
        { _id: id, challengeId, state: "sending" },
        { $set: { state: "failed" } }
      );
      res.set("Retry-After", String(quota.retryAfter));
      return res.status(quota.status).json({
        success: false,
        message: quota.status === 429
          ? "OTP request limit reached. Please try again later."
          : "OTP service unavailable. Please try again later.",
        retryAfter: quota.retryAfter,
      });
    }

    // SEND REAL SMS USING MSG91

    let providerRequestId;

    try {
      providerRequestId =
        await sendSMSOTP(phone);
    } catch {
      await SmsOTP.updateOne(
        {
          _id: id,
          challengeId,
          state: "sending",
        },
        {
          $set: {
            state: "failed",
          },
        }
      );

      return res.status(503).json({
        success: false,
        message:
          "Unable to send OTP. Please try again later.",
      });
    }

    // SAVE MSG91 REQUEST ID

    const result = await SmsOTP.updateOne(
      {
        _id: id,
        challengeId,
        state: "sending",
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          providerRequestId,
          state: "pending",
        },
      }
    );

    if (!result.matchedCount) {
      return res.status(409).json({
        success: false,
        message: "OTP request expired or changed",
      });
    }

    return res.status(201).json({
      success: true,
      message:
        "OTP sent to your mobile number",

      expiresIn: 300,
      resendAfter: 60,
    });
  } catch {
    console.error(
      "ManChat OTP send service failed"
    );

    return res.status(503).json({
      success: false,
      message: "OTP service unavailable",
    });
  }
};

// VERIFY REAL SMS OTP

const verifyOTP = async (req, res) => {
  res.set("Cache-Control", "no-store");

  const { phone, otp, purpose } =
    req.body || {};

  if (
    !validPhone(phone) ||
    !validPurpose(purpose) ||
    !validOTP(otp)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid OTP request",
    });
  }

  const id = challengeKey(phone, purpose);

  try {
    // CLAIM VERIFICATION ATTEMPT
    // Prevent simultaneous verification

    const row =
      await SmsOTP.findOneAndUpdate(
        {
          _id: id,
          phone,
          purpose,
          state: "pending",

          isVerified: false,

          attempts: {
            $lt: MAX_ATTEMPTS,
          },

          expiresAt: {
            $gt: new Date(),
          },
        },
        {
          $inc: {
            attempts: 1,
          },

          $set: {
            state: "verifying",
          },
        },
        {
          new: true,
        }
      ).select("+providerRequestId");

    if (!row) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid, expired or exhausted OTP request",
      });
    }

    // VERIFY WITH MSG91

    try {
      const verified =
        await verifySMSOTP(
          row.providerRequestId,
          otp,
          phone
        );

      if (verified !== true) {
        throw new Error(
          "OTP verification failed"
        );
      }
    } catch {
      await SmsOTP.updateOne(
        {
          _id: id,
          challengeId: row.challengeId,
          state: "verifying",
        },
        {
          $set: {
            state:
              row.attempts >= MAX_ATTEMPTS
                ? "failed"
                : "pending",
          },
        }
      );

      return res.status(400).json({
        success: false,
        message:
          "OTP verification failed or expired",
      });
    }

    // GENERATE MANCHAT VERIFICATION TOKEN

    const verificationToken =
      randomBytes(32).toString("hex");

    const grantHash = hashToken(
      verificationToken
    );

    // SAVE SINGLE-USE VERIFICATION GRANT

    const result =
      await SmsOTP.findOneAndUpdate(
        {
          _id: id,

          challengeId: row.challengeId,

          state: "verifying",
          isVerified: false,

          expiresAt: {
            $gt: new Date(),
          },
        },
        {
          $set: {
            isVerified: true,
            state: "verified",

            verificationGrantHash:
              grantHash,

            expiresAt: new Date(
              Date.now() +
                GRANT_EXPIRY_MS
            ),
          },

          $unset: {
            providerRequestId: 1,
          },
        },
        {
          new: true,
        }
      );

    if (!result) {
      return res.status(409).json({
        success: false,
        message:
          "OTP request changed or expired",
      });
    }

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      verificationToken,
    });
  } catch {
    console.error(
      "ManChat OTP verify service failed"
    );

    return res.status(503).json({
      success: false,
      message: "OTP service unavailable",
    });
  }
};

module.exports = {
  sendOTP,
  verifyOTP,
};
