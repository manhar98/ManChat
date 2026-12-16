const mongoose = require("mongoose");
const DeletionLock = require("../models/SavedMediaDeletionLock");
const {
  buildDeletedIdentity,
  renewDeletedLockInTransaction,
  tombstoneFilter,
} = require("./savedUserDeletedMediaGuard");

const SavedMessage = require("../models/SavedMessage");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const SavedMediaCleanup = require(
  "../models/SavedMediaCleanup"
);

const {
  isDedicatedSavedAsset,
} = require("../utils/savedMediaAssetIdentity");

function validId(value) {
  return /^[a-f0-9]{24}$/i.test(String(value));
}

function validateCleanupIdentity({
  owner,
  publicId,
  resourceType,
  providerResult,
}) {
  if (!validId(owner)) {
    throw new Error("Invalid cleanup owner");
  }

  if (!isDedicatedSavedAsset(publicId, resourceType)) {
    throw new Error("Invalid dedicated cleanup asset");
  }

  if (!["ok", "not found"].includes(providerResult)) {
    throw new Error("Provider cleanup not confirmed");
  }

  return true;
}

// Complete a confirmed failed-upload cleanup.
// Tracking and queue completion share one transaction.

async function finalizeFailedUploadCleanup(
  job,
  providerResult,
  assetLock
) {
  validateCleanupIdentity({
    owner: job.owner,
    publicId: job.publicId,
    resourceType: job.resourceType,
    providerResult,
  });

  if (!validId(job._id) || !job.lockToken) {
    throw new Error("Invalid cleanup job");
  }

  // This is a capability from the current worker, not a client input.
  if (
    !assetLock ||
    !validId(assetLock._id) ||
    !validId(assetLock.owner) ||
    String(assetLock.owner) !== String(job.owner) ||
    assetLock.publicId !== job.publicId ||
    assetLock.resourceType !== job.resourceType ||
    typeof assetLock.lockToken !== "string" ||
    !assetLock.lockToken
  ) {
    throw new Error("Invalid cleanup asset lock");
  }

  return mongoose.connection.transaction(
    async session => {

      const now = new Date();

      // A conditional write to the lock document participates in
      // the same transaction as tracking and queue completion.
      // A competing takeover/renewal must serialize with this write.
      const activeLock = await DeletionLock.updateOne(
        {
          _id: assetLock._id,
          owner: job.owner,
          publicId: job.publicId,
          resourceType: job.resourceType,
          lockToken: assetLock.lockToken,
          lockedUntil: { $gt: now },
        },
        {
          $set: {
            lockedUntil: new Date(now.getTime() + 5 * 60 * 1000),
          },
        },
        { session, runValidators: true }
      );

      if (activeLock.matchedCount !== 1) {
        throw new Error("Cleanup asset lock lost");
      }

      const tracking =
        await SavedUploadTracking.updateOne(
          {
            owner: job.owner,
            publicId: job.publicId,
            resourceType: job.resourceType,
            status: "recovery_pending",
            savedMessageId: null,
            completedAt: null,
            cleanupCompletedAt: null,

            deletionFencedAt: {
              $type: "date",
              $lte: now,
            },

            providerCompletedAt: {
              $type: "date",
              $lte: now,
            },

            leaseUntil: { $lte: now },
          },
          {
            $set: {
              cleanupCompletedAt: now,
              cleanupReason: "failed_upload",
              cleanupProviderResult: providerResult,
            },
          },
          {
            session,
            runValidators: true,
          }
        );

      if (tracking.matchedCount !== 1) {
        throw new Error(
          "Cleanup tracking unavailable"
        );
      }

      const queue =
        await SavedMediaCleanup.updateOne(
          {
            _id: job._id,
            owner: job.owner,
            publicId: job.publicId,
            resourceType: job.resourceType,
            status: "processing",
            lockToken: job.lockToken,
            lockedUntil: { $gt: new Date() },
          },
          {
            $set: {
              status: "completed",
              completedAt: now,
              lockedUntil: null,
              lockToken: null,
              lastError: "",
            },
          },
          {
            session,
            runValidators: true,
          }
        );

      if (queue.matchedCount !== 1) {
        throw new Error("Cleanup queue lock lost");
      }

      return {
        matchedCount: 1,
        completed: true,
      };
    }
  );
}

// Complete a confirmed user-deleted file.
// The tombstone and storage usage are released together.
//
// This function must only be called by a verified,
// locked deletion executor after provider confirmation.

async function finalizeDeletedSavedMedia(
  item,
  providerResult,
  session,
  assetLock
) {
  if (!session?.inTransaction()) {
    throw new Error(
      "Active cleanup transaction required"
    );
  }

  if (!item?.deletedAt || !validId(item._id)) {
    throw new Error("Invalid deleted saved item");
  }

  if (!item.attachment) {
    throw new Error("Missing deleted attachment");
  }

  const {
    publicId,
    resourceType,
    fileSize,
  } = item.attachment;

  validateCleanupIdentity({
    owner: item.owner,
    publicId,
    resourceType,
    providerResult,
  });

  const now = new Date();
  const identity = buildDeletedIdentity(item);
  if (identity.deletedAt > now) throw new Error("Invalid future deletion date");
  await renewDeletedLockInTransaction(identity, assetLock, session, now);

  const tracking =
    await SavedUploadTracking.updateOne(
      {
        owner: item.owner,
        savedMessageId: item._id,
        publicId,
        resourceType,
        fileSize,
        status: "committed",
        cleanupCompletedAt: null,
        deletionFencedAt: { $type: "date", $lte: now },

        completedAt: {
          $type: "date",
          $lte: now,
        },

        providerCompletedAt: {
          $type: "date",
          $lte: now,
        },
      },
      {
        $set: {
          cleanupCompletedAt: now,
          cleanupReason: "user_deleted",
          cleanupProviderResult: providerResult,
        },
      },
      {
        session,
        runValidators: true,
      }
    );

  if (tracking.matchedCount !== 1) {
    throw new Error(
      "Committed cleanup tracking unavailable"
    );
  }

  const removed = await SavedMessage.deleteOne(
    tombstoneFilter(identity),
    { session }
  );

  if (removed.deletedCount !== 1) {
    throw new Error(
      "Deleted saved message unavailable"
    );
  }

  return {
    completed: true,
    releasedBytes: fileSize,
    releasedItems: 1,
  };
}

module.exports = {
  validateCleanupIdentity,
  finalizeFailedUploadCleanup,
  finalizeDeletedSavedMedia,
};
