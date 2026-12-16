const {
  SAVED_MEDIA_PREFIX,
  isDedicatedSavedAsset,
} = require("./savedMediaAssetIdentity");

function isReservedSavedAsset(publicId) {
  return (
    typeof publicId === "string" &&
    publicId.toLowerCase().startsWith(
      SAVED_MEDIA_PREFIX.toLowerCase()
    )
  );
}

function assertNormalMediaAsset(attachment) {
  if (
    !attachment ||
    typeof attachment.publicId !== "string" ||
    !attachment.publicId.trim()
  ) {
    throw new Error("Invalid media asset");
  }

  if (isReservedSavedAsset(attachment.publicId)) {
    throw new Error(
      "Saved media asset reuse is not allowed"
    );
  }

  return true;
}

function assertSavedMediaAsset(attachment) {
  if (
    !attachment ||
    !isDedicatedSavedAsset(
      attachment.publicId,
      attachment.resourceType
    )
  ) {
    throw new Error(
      "Invalid dedicated saved media asset"
    );
  }

  return true;
}

function assertUploadAssetIdentity({
  publicId,
  resourceType,
  result,
  savedUpload = false,
}) {
  if (
    !result ||
    result.public_id !== publicId ||
    result.resource_type !== resourceType
  ) {
    throw new Error(
      "Cloudinary asset identity mismatch"
    );
  }

  const attachment = {
    publicId: result.public_id,
    resourceType: result.resource_type,
  };

  if (savedUpload) {
    return assertSavedMediaAsset(attachment);
  }

  return assertNormalMediaAsset(attachment);
}

module.exports = {
  isReservedSavedAsset,
  assertNormalMediaAsset,
  assertSavedMediaAsset,
  assertUploadAssetIdentity,
};
