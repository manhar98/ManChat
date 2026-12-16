const { isDedicatedSavedAsset } = require("../utils/savedMediaAssetIdentity");
const mongoose = require("mongoose");

const {
  acquireDeletionLock,
  verifyDeletionLock,
  renewDeletionLock,
  releaseDeletionLock,
} = require("./savedMediaDeletionLockService");

const {
  ensureFailedUploadFence,
} = require("./savedMediaDeletionFenceService");

const {
  finalizeFailedUploadCleanup,
} = require("./savedCleanupCompletionService");

const cloudinary = require("../config/cloudinary");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const SavedMediaCleanup = require(
  "../models/SavedMediaCleanup"
);

const {
  claimCleanupJob,
  protectCleanupJob,
  retryCleanupJob,
} = require("./savedMediaCleanupQueue");

const {
  checkAssetProtection,
} = require("./savedMediaReferenceService");

// Verify that the asset belongs to a failed,
// confirmed and fenced Saved Messages upload.

async function findTracking(job) {
  return SavedUploadTracking.findOne({
    publicId: job.publicId,
    resourceType: job.resourceType,
    owner: job.owner,
  })
    .read("primary")
    .lean();
}

async function verifyJobLock(job) {
  return Boolean(
    await SavedMediaCleanup.exists({
      _id: job._id,
      owner: job.owner,
      publicId: job.publicId,
      resourceType: job.resourceType,
      status: "processing",
      lockToken: job.lockToken,
      lockedUntil: { $gt: new Date() },
    }).read("primary")
  );
}

function isEligibleForCleanup(
  job,
  tracking,
  now = Date.now()
) {
  if (!job || !tracking) return false;

  if (
    !isDedicatedSavedAsset(
      job.publicId,
      job.resourceType
    )
  ) {
    return false;
  }

  if (
    !["image", "video", "raw"]
      .includes(job.resourceType)
  ) {
    return false;
  }

  if (
    !job.owner ||
    !tracking.owner ||
    String(job.owner) !== String(tracking.owner)
  ) {
    return false;
  }

  if (
    job.publicId !== tracking.publicId ||
    job.resourceType !== tracking.resourceType
  ) {
    return false;
  }

  if (
    tracking.status !== "recovery_pending" ||
    tracking.savedMessageId ||
    tracking.completedAt ||
    tracking.cleanupCompletedAt
  ) {
    return false;
  }

  if (
    !tracking.providerCompletedAt ||
    !tracking.leaseUntil
  ) {
    return false;
  }

  const confirmedAt =
    new Date(tracking.providerCompletedAt).getTime();

  const leaseUntil =
    new Date(tracking.leaseUntil).getTime();

  if (
    !Number.isFinite(confirmedAt) ||
    !Number.isFinite(leaseUntil) ||
    confirmedAt > now ||
    leaseUntil > now
  ) {
    return false;
  }

  return true;
}

function createCleanupProcessor({
  isConnected = () =>
    mongoose.connection.readyState === 1,

  claim = claimCleanupJob,

  getTracking = findTracking,

  checkReferences = checkAssetProtection,

  verifyLock = verifyJobLock,

  acquireAssetLock = acquireDeletionLock,
  verifyAssetLock = verifyDeletionLock,
  renewAssetLock = renewDeletionLock,
  releaseAssetLock = releaseDeletionLock,
  ensureFence = ensureFailedUploadFence,

  complete = finalizeFailedUploadCleanup,

  protect = protectCleanupJob,

  retry = retryCleanupJob,

  destroy = (publicId, options) =>
    cloudinary.uploader.destroy(
      publicId,
      options
    ),

  allowDeletion = false,
} = {}) {

  let running = false;

  async function runOne() {
    if (running || !isConnected()) {
      return { status: "skipped" };
    }

    // Disabled by default.
    // Do not claim or modify jobs while disabled.
    if (allowDeletion !== true) {
      return { status: "disabled" };
    }

    running = true;

    let job = null;
    let assetLock = null;

    async function finish(action, status) {
      const result = await action(job);

      if (result?.matchedCount !== 1) {
        return { status: "lock_lost" };
      }

      return { status };
    }

    try {
      job = await claim();

      if (!job) {
        return { status: "empty" };
      }

      const tracking = await getTracking(job);

      // Unknown or unsafe assets must not be deleted.
      if (!isEligibleForCleanup(job, tracking)) {
        return await finish(
          protect,
          "protected"
        );
      }

      const references =
        await checkReferences(job.publicId);

      // Database errors must trigger retry.
      if (references?.checked !== true) {
        return await finish(retry, "retry");
      }

      // Only a confirmed empty reference list
      // is eligible for further processing.
      if (
        references.protected !== false ||
        !Array.isArray(references.references) ||
        references.references.length !== 0
      ) {
        return await finish(
          protect,
          "protected"
        );
      }

      // Recheck the tracking record before deletion.
      const latestTracking =
        await getTracking(job);

      if (
        !isEligibleForCleanup(
          job,
          latestTracking
        )
      ) {
        return await finish(
          protect,
          "protected"
        );
      }

      if (!await verifyLock(job)) {
        return { status: "lock_lost" };
      }

      // Acquire an exclusive persistent asset lock.

      const candidate = await acquireAssetLock(job);

      if (!candidate) {
        return await finish(retry, "retry");
      }

      if (
        String(candidate.owner) !== String(job.owner) ||
        candidate.publicId !== job.publicId ||
        candidate.resourceType !== job.resourceType
      ) {
        return await finish(retry, "retry");
      }

      assetLock = candidate;

      if (await verifyAssetLock(assetLock) !== true) {
        return await finish(retry, "retry");
      }

      // Permanently block failed uploads from committing.

      if (await ensureFence(job) !== true) {
        return await finish(retry, "retry");
      }

      // Repeat the reference check after fencing.

      const finalReferences =
        await checkReferences(job.publicId);

      if (finalReferences?.checked !== true) {
        return await finish(retry, "retry");
      }

      if (
        finalReferences.protected !== false ||
        !Array.isArray(finalReferences.references) ||
        finalReferences.references.length !== 0
      ) {
        return await finish(protect, "protected");
      }

      const finalTracking = await getTracking(job);

      if (!isEligibleForCleanup(job, finalTracking)) {
        return await finish(protect, "protected");
      }

      // Renew the asset lease before provider operation.

      if (await renewAssetLock(assetLock) !== true) {
        return await finish(retry, "retry");
      }

      if (!await verifyLock(job)) {
        return { status: "lock_lost" };
      }

      if (await verifyAssetLock(assetLock) !== true) {
        return await finish(retry, "retry");
      }

      const result = await destroy(
        job.publicId,
        {
          resource_type: job.resourceType,
          type: "authenticated",
          invalidate: true,
        }
      );

      if (
        !["ok", "not found"]
          .includes(result?.result)
      ) {
        return await finish(retry, "retry");
      }

      // Provider success alone cannot complete cleanup.
      // Both worker locks must still be valid.

      if (!await verifyLock(job)) {
        return { status: "lock_lost" };
      }

      if (await verifyAssetLock(assetLock) !== true) {
        return await finish(retry, "retry");
      }

      // Queue and tracking completion share one transaction.

      return await finish(
        currentJob =>
          complete(currentJob, result.result, assetLock),
        "completed"
      );

    } catch {
      if (job) {
        try {
          return await finish(retry, "retry");
        } catch {
          return { status: "retry_unconfirmed" };
        }
      }

      return { status: "failed" };

    } finally {
      try {
        if (assetLock) {
          await releaseAssetLock(assetLock);
        }
      } catch {
        console.error("SAVED ASSET LOCK RELEASE FAILED");
      } finally {
        running = false;
      }
    }
  }

  return { runOne };
}

module.exports = {
  isEligibleForCleanup,
  createCleanupProcessor,
};
