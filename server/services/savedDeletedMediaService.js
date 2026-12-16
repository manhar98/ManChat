const { isDedicatedSavedAsset } = require("../utils/savedMediaAssetIdentity");
const SavedMessage = require("../models/SavedMessage");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const {
  checkAssetProtection,
} = require("./savedMediaReferenceService");

function hasMatchingTracking(item, tracking) {
  if (!item?.deletedAt || !item?.attachment || !tracking) {
    return false;
  }

  const attachment = item.attachment;

  return (
    tracking.status === "committed" &&
    !tracking.cleanupCompletedAt &&
    Boolean(tracking.completedAt) &&
    Boolean(tracking.providerCompletedAt) &&
    String(tracking.owner) === String(item.owner) &&
    String(tracking.savedMessageId) === String(item._id) &&
    tracking.publicId === attachment.publicId &&
    tracking.resourceType === attachment.resourceType &&
    tracking.fileSize === attachment.fileSize
  );
}

async function getTracking(item) {
  return SavedUploadTracking.findOne({
    owner: item.owner,
    savedMessageId: item._id,
    publicId: item.attachment.publicId,
    resourceType: item.attachment.resourceType,
  })
    .read("primary")
    .lean();
}

function createDeletedMediaService({
  findTracking = getTracking,
  checkReferences = checkAssetProtection,
} = {}) {

  async function inspect(item) {
    if (!item?.deletedAt) {
      return {
        eligible: false,
        reason: "NOT_DELETED",
      };
    }

    if (!item.attachment) {
      return {
        eligible: item.messageType === "text",
        reason: item.messageType === "text"
          ? "TEXT_NOTE"
          : "INVALID_ATTACHMENT",
      };
    }

    const { publicId, resourceType } = item.attachment;

    if (
      !isDedicatedSavedAsset(
      publicId,
      resourceType
    ) ||
      !["image", "video", "raw"].includes(resourceType)
    ) {
      return {
        eligible: false,
        reason: "INVALID_ASSET",
      };
    }

    try {
      const tracking = await findTracking(item);

      if (!hasMatchingTracking(item, tracking)) {
        return {
          eligible: false,
          reason: "TRACKING_NOT_CONFIRMED",
        };
      }

      const references = await checkReferences(
        publicId,
        {
          excludeSavedId: item._id,
        }
      );

      if (references?.checked !== true) {
        return {
          eligible: false,
          reason: "REFERENCE_CHECK_FAILED",
        };
      }

      if (
        references.protected !== false ||
        !Array.isArray(references.references) ||
        references.references.length !== 0
      ) {
        return {
          eligible: false,
          reason: "ASSET_REFERENCED",
        };
      }

      return {
        eligible: true,
        reason: "REVIEW_PASSED",
      };

    } catch {
      return {
        eligible: false,
        reason: "SAFETY_CHECK_FAILED",
      };
    }
  }

  return { inspect };
}

const service = createDeletedMediaService();

module.exports = {
  hasMatchingTracking,
  createDeletedMediaService,
  inspectDeletedMedia: service.inspect,
};
