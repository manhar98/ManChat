const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const SavedMediaCleanup = require("../models/SavedMediaCleanup");

const LOCK_DURATION = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;

const RESOURCE_TYPES = ["image", "video", "raw"];

const REASONS = [
  "upload_failed",
  "database_save_failed",
  "quota_rejected",
  "manual_cleanup",
];

function validateAsset({
  publicId,
  resourceType,
  owner,
  reason,
}) {
  if (
    typeof publicId !== "string" ||
    publicId.length > 500 ||
    !publicId.startsWith("man-chat/media/") ||
    publicId.includes("..")
  ) {
    throw new Error("Invalid cleanup asset");
  }

  if (!RESOURCE_TYPES.includes(resourceType)) {
    throw new Error("Invalid resource type");
  }

  if (!/^[a-f0-9]{24}$/i.test(String(owner))) {
    throw new Error("Invalid cleanup owner");
  }

  if (!REASONS.includes(reason)) {
    throw new Error("Invalid cleanup reason");
  }

  return true;
}

async function enqueueSavedMediaCleanup({
  publicId,
  resourceType,
  owner,
  reason,
}) {
  validateAsset({
    publicId,
    resourceType,
    owner,
    reason,
  });

  const filter = {
    publicId,
    resourceType,
  };

  const values = {
    publicId,
    resourceType,
    owner: new mongoose.Types.ObjectId(String(owner)),
    reason,
    status: "pending",
    attempts: 0,
    nextRetryAt: new Date(
      Date.now() + 15 * 60 * 1000
    ),
  };

  try {
    return await SavedMediaCleanup.findOneAndUpdate(
      filter,
      { $setOnInsert: values },
      {
        upsert: true,
        returnDocument: "after",
        runValidators: true,
      }
    );
  } catch (error) {
    if (error.code === 11000) {
      return SavedMediaCleanup.findOne(filter);
    }

    throw error;
  }
}

async function claimCleanupJob() {
  const now = new Date();
  const lockToken = randomUUID();

  return SavedMediaCleanup.findOneAndUpdate(
    {
      attempts: { $lt: MAX_ATTEMPTS },

      $or: [
        {
          status: "pending",
          nextRetryAt: { $lte: now },
        },
        {
          status: "processing",
          lockedUntil: { $lte: now },
        },
      ],
    },
    {
      $set: {
        status: "processing",
        lockToken,
        lockedUntil: new Date(
          Date.now() + LOCK_DURATION
        ),
      },
      $inc: { attempts: 1 },
    },
    {
      sort: {
        nextRetryAt: 1,
        _id: 1,
      },
      returnDocument: "after",
    }
  );
}

function jobFilter(job) {
  if (!job?._id || !job.lockToken) {
    throw new Error("Invalid cleanup job lock");
  }

  return {
    _id: job._id,
    status: "processing",
    lockToken: job.lockToken,
    lockedUntil: { $gt: new Date() },
  };
}

async function completeCleanupJob(job) {
  return SavedMediaCleanup.updateOne(
    jobFilter(job),
    {
      $set: {
        status: "completed",
        completedAt: new Date(),
        lockedUntil: null,
        lockToken: null,
        lastError: "",
      },
    }
  );
}

async function protectCleanupJob(job) {
  return SavedMediaCleanup.updateOne(
    jobFilter(job),
    {
      $set: {
        status: "protected",
        lockedUntil: null,
        lockToken: null,
        lastError: "Active asset reference found",
      },
    }
  );
}

function calculateRetryDelay(attempts) {
  const minutes = Math.min(
    360,
    5 * Math.pow(2, Math.max(0, attempts - 1))
  );

  return minutes * 60 * 1000;
}

async function retryCleanupJob(job) {
  const exhausted = job.attempts >= MAX_ATTEMPTS;

  return SavedMediaCleanup.updateOne(
    jobFilter(job),
    {
      $set: {
        status: exhausted ? "failed" : "pending",

        nextRetryAt: new Date(
          Date.now() +
          calculateRetryDelay(job.attempts)
        ),

        lockedUntil: null,
        lockToken: null,
        lastError: "Cloudinary cleanup not confirmed",
      },
    }
  );
}

async function recoverExhaustedJobs() {
  return SavedMediaCleanup.updateMany(
    {
      status: "processing",
      lockedUntil: { $lte: new Date() },
      attempts: { $gte: MAX_ATTEMPTS },
    },
    {
      $set: {
        status: "failed",
        lockedUntil: null,
        lockToken: null,
        lastError: "Cleanup lease expired",
      },
    }
  );
}

module.exports = {
  MAX_ATTEMPTS,
  LOCK_DURATION,
  validateAsset,
  enqueueSavedMediaCleanup,
  claimCleanupJob,
  completeCleanupJob,
  protectCleanupJob,
  calculateRetryDelay,
  retryCleanupJob,
  recoverExhaustedJobs,
};
