
"use strict";

const {
  randomBytes,
  createHash,
} = require("node:crypto");

const validPhone = (phone) =>
  typeof phone === "string" &&
  /^\d{10}$/.test(phone);

const validPurpose = (purpose) =>
  ["register", "reset-password"].includes(
    purpose
  );

// HASH VERIFICATION TOKEN

const digest = (token) =>
  createHash("sha256")
    .update(token, "ascii")
    .digest("hex");

// LEGACY OTP GRANT
// Preserved for existing compatibility

async function issueGrant(
  OTP,
  {
    phone,
    purpose,
    otp,
    now = new Date(),
  }
) {
  if (
    !validPhone(phone) ||
    !validPurpose(purpose) ||
    typeof otp !== "string" ||
    !/^\d{6}$/.test(otp)
  ) {
    return null;
  }

  const token =
    randomBytes(32).toString("hex");

  const row = await OTP.findOneAndUpdate(
    {
      phone,
      purpose,
      otp,
      expiresAt: { $gt: now },
      isVerified: false,
    },
    {
      $set: {
        isVerified: true,
        verificationGrantHash:
          digest(token),
      },
    },
    {
      new: true,
    }
  );

  return row ? token : null;
}

// SECURE SINGLE-USE GRANT CONSUMPTION

async function consumeGrant(
  OTP,
  {
    phone,
    purpose,
    token,
    now = new Date(),
    retainChallenge = false,
  }
) {
  if (
    !validPhone(phone) ||
    !validPurpose(purpose) ||
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return false;
  }

  const filter = {
    phone,
    purpose,
    isVerified: true,
    expiresAt: { $gt: now },

    verificationGrantHash:
      digest(token),
  };

  // REAL SMS OTP
  // Preserve resend cooldown

  if (retainChallenge) {
    const row = await OTP.findOneAndUpdate(
      {
        ...filter,
        state: "verified",
      },
      {
        $set: {
          state: "consumed",
          isVerified: false,
        },

        $unset: {
          verificationGrantHash: 1,
          providerRequestId: 1,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    return Boolean(row);
  }

  // LEGACY COMPATIBILITY

  return Boolean(
    await OTP.findOneAndDelete(filter)
  );
}

module.exports = {
  issueGrant,
  consumeGrant,
  validPhone,
};
