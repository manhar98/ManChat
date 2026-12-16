const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const {
  isDedicatedSavedAsset,
} = require("../utils/savedMediaAssetIdentity");

function validId(value) {
  return /^[a-f0-9]{24}$/i.test(String(value));
}

function buildFenceFilter(
  identity,
  now = new Date()
) {
  if (!identity || !validId(identity.owner)) {
    throw new Error("Invalid fence owner");
  }

  if (!isDedicatedSavedAsset(
    identity.publicId,
    identity.resourceType
  )) {
    throw new Error("Invalid dedicated fence asset");
  }

  const filter = {
    owner: identity.owner,
    publicId: identity.publicId,
    resourceType: identity.resourceType,

    cleanupCompletedAt: null,
    deletionFencedAt: null,

    providerCompletedAt: {
      $type: "date",
      $lte: now,
    },
  };

  if (identity.kind === "failed_upload") {

    return {
      ...filter,
      status: "recovery_pending",
      savedMessageId: null,
      completedAt: null,
      leaseUntil: {
        $lte: now,
      },
    };
  }

  throw new Error("Unsupported fence kind");
}

function createDeletionFenceService({
  Model = SavedUploadTracking,
  now = () => new Date(),
} = {}) {

  async function fenceFailedUpload(identity) {

    const timestamp = now();

    const filter = buildFenceFilter(
      {
        owner: identity.owner,
        publicId: identity.publicId,
        resourceType: identity.resourceType,
        kind: "failed_upload",
      },
      timestamp
    );

    const result = await Model.updateOne(
      filter,
      {
        $set: {
          deletionFencedAt: timestamp,
        },
      },
      {
        runValidators: true,
      }
    );

    return result.matchedCount === 1;
  }

  async function ensureFailedUploadFence(identity) {
    const timestamp = now();

    const filter = buildFenceFilter(
      {
        owner: identity.owner,
        publicId: identity.publicId,
        resourceType: identity.resourceType,
        kind: "failed_upload",
      },
      timestamp
    );

    const result = await Model.updateOne(
      filter,
      {
        $set: {
          deletionFencedAt: timestamp,
        },
      },
      {
        runValidators: true,
        writeConcern: { w: "majority" },
      }
    );

    if (
      !result ||
      ![0, 1].includes(result.matchedCount)
    ) {
      throw new Error("Fence update not confirmed");
    }

    // An existing fence can be reused only if
    // the asset is still eligible for cleanup.

    const persisted = await Model.exists({
      ...filter,

      deletionFencedAt: {
        $type: "date",
        $lte: timestamp,
      },
    })
      .read("primary")
      .readConcern("majority");

    return Boolean(persisted);
  }

  return {
    fenceFailedUpload,
    ensureFailedUploadFence,
  };
}

const service = createDeletionFenceService();

module.exports = {
  buildFenceFilter,
  createDeletionFenceService,
  fenceFailedUpload: service.fenceFailedUpload,
  ensureFailedUploadFence: service.ensureFailedUploadFence,
};
