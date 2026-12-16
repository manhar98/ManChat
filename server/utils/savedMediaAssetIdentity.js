const { randomUUID } = require("node:crypto");

const SAVED_MEDIA_PREFIX =
  "man-chat/media/saved-v2/";

const RESOURCE_TYPES = [
  "image",
  "video",
  "raw",
];

const RAW_EXTENSIONS = [
  "pdf",
  "docx",
  "xlsx",
];

const UUID_PATTERN =
  "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";

const MEDIA_PATTERN = new RegExp(
  "^" + SAVED_MEDIA_PREFIX +
  UUID_PATTERN + "$"
);

const RAW_PATTERN = new RegExp(
  "^" + SAVED_MEDIA_PREFIX +
  UUID_PATTERN +
  "\\.(pdf|docx|xlsx)$"
);

// Generate a dedicated Saved Messages asset ID.

function createSavedMediaPublicId(
  resourceType,
  extension
) {
  if (!RESOURCE_TYPES.includes(resourceType)) {
    throw new Error("Invalid saved resource type");
  }

  const publicId =
    SAVED_MEDIA_PREFIX + randomUUID();

  if (resourceType === "raw") {
    if (!RAW_EXTENSIONS.includes(extension)) {
      throw new Error("Invalid saved document extension");
    }

    return publicId + "." + extension;
  }

  return publicId;
}

// Validate dedicated Saved Messages asset identity.

function isDedicatedSavedAsset(
  publicId,
  resourceType
) {
  if (
    typeof publicId !== "string" ||
    !RESOURCE_TYPES.includes(resourceType)
  ) {
    return false;
  }

  if (resourceType === "raw") {
    return RAW_PATTERN.test(publicId);
  }

  return MEDIA_PATTERN.test(publicId);
}

module.exports = {
  SAVED_MEDIA_PREFIX,
  createSavedMediaPublicId,
  isDedicatedSavedAsset,
};
