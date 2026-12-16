const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const LEASE_DURATION = 15 * 60 * 1000;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const ACTIVE_STATUSES = [
  "prepared",
  "uploading",
  "uploaded",
];

function validId(value) {
  return /^[a-f0-9]{24}$/i.test(String(value));
}

function validateTrackingData({
  owner,
  publicId,
  resourceType,
  fileSize,
}) {
  if (!validId(owner)) {
    throw new Error("Invalid upload owner");
  }

  if (
    typeof publicId !== "string" ||
    publicId.length > 500 ||
    !publicId.startsWith("man-chat/media/") ||
    publicId.includes("..")
  ) {
    throw new Error("Invalid upload public ID");
  }

  if (!["image", "video", "raw"].includes(resourceType)) {
    throw new Error("Invalid resource type");
  }

  if (
    !Number.isSafeInteger(fileSize) ||
    fileSize < 1 ||
    fileSize > MAX_FILE_SIZE
  ) {
    throw new Error("Invalid upload file size");
  }

  return true;
}

async function prepareUpload(data) {
  validateTrackingData(data);

  const leaseToken = randomUUID();

  const tracking = await SavedUploadTracking.create({
    owner: new mongoose.Types.ObjectId(String(data.owner)),
    publicId: data.publicId,
    resourceType: data.resourceType,
    fileSize: data.fileSize,
    status: "prepared",
    leaseToken,
    leaseUntil: new Date(Date.now() + LEASE_DURATION),
  });

  return {
    trackingId: tracking._id,
    leaseToken,
  };
}

function activeLeaseFilter(
  trackingId,
  leaseToken,
  statuses = ACTIVE_STATUSES
) {
  if (
    !validId(trackingId) ||
    typeof leaseToken !== "string" ||
    !leaseToken
  ) {
    throw new Error("Invalid upload tracking lease");
  }

  return {
    _id: trackingId,
    leaseToken,
    status: { $in: statuses },
    deletionFencedAt: null,
    cleanupCompletedAt: null,
    leaseUntil: { $gt: new Date() },
  };
}

function assertUpdated(result) {
  if (result.matchedCount !== 1) {
    throw new Error("Upload tracking lease unavailable");
  }

  return true;
}

async function markUploading(trackingId, leaseToken) {
  const result = await SavedUploadTracking.updateOne(
    activeLeaseFilter(
      trackingId,
      leaseToken,
      ["prepared"]
    ),
    {
      $set: {
        status: "uploading",
        leaseUntil: new Date(Date.now() + LEASE_DURATION),
      },
    }
  );

  return assertUpdated(result);
}

async function renewUploadLease(trackingId, leaseToken) {
  const result = await SavedUploadTracking.updateOne(
    activeLeaseFilter(trackingId, leaseToken),
    {
      $set: {
        leaseUntil: new Date(Date.now() + LEASE_DURATION),
      },
    }
  );

  return assertUpdated(result);
}

async function markUploaded(trackingId, leaseToken) {
  const result = await SavedUploadTracking.updateOne(
    activeLeaseFilter(
      trackingId,
      leaseToken,
      ["uploading"]
    ),
    {
      $set: {
        status: "uploaded",
        providerCompletedAt: new Date(),
        leaseUntil: new Date(Date.now() + LEASE_DURATION),
      },
    }
  );

  return assertUpdated(result);
}

async function markUploadCommitted(
  trackingId,
  leaseToken,
  savedMessageId,
  session
) {
  if (!validId(savedMessageId)) {
    throw new Error("Invalid saved message ID");
  }

  if (!session?.inTransaction()) {
    throw new Error("Active database transaction required");
  }

  const SavedMessage = require("../models/SavedMessage");

  const item = await SavedMessage.findById(
    savedMessageId
  ).session(session).lean();

  if (!item?.attachment || item.deletedAt) {
    throw new Error("Saved media record unavailable");
  }

  const result = await SavedUploadTracking.updateOne(
    {
      ...activeLeaseFilter(
        trackingId,
        leaseToken,
        ["uploaded"]
      ),

      owner: item.owner,

      publicId: item.attachment.publicId,

      resourceType: item.attachment.resourceType,

      fileSize: item.attachment.fileSize,
    },

    {
      $set: {
        status: "committed",
        savedMessageId,
        completedAt: new Date(),
      },
    },

    {
      session,
      runValidators: true,
    }
  );

  return assertUpdated(result);
}

async function findExpiredUploads(limit = 20) {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new Error("Invalid recovery batch size");
  }

  return SavedUploadTracking.find({
    status: { $in: ACTIVE_STATUSES },
    leaseUntil: { $lte: new Date() },
  })
    .sort({ leaseUntil: 1, _id: 1 })
    .limit(limit)
    .lean();
}

async function markRecoveryPending(trackingId) {
  if (!validId(trackingId)) {
    throw new Error("Invalid tracking ID");
  }

  return SavedUploadTracking.findOneAndUpdate(
    {
      _id: trackingId,
      status: { $in: ACTIVE_STATUSES },
      leaseUntil: { $lte: new Date() },
    },
    {
      $set: {
        status: "recovery_pending",
      },
    },
    {
      returnDocument: "after",
    }
  );
}

module.exports = {
  LEASE_DURATION,
  MAX_FILE_SIZE,
  ACTIVE_STATUSES,
  validId,
  validateTrackingData,
  activeLeaseFilter,
  prepareUpload,
  markUploading,
  renewUploadLease,
  markUploaded,
  markUploadCommitted,
  findExpiredUploads,
  markRecoveryPending,
};
