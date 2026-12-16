const { assertUploadAssetIdentity } = require("./savedMediaReferenceGuard");
const { createSavedMediaPublicId } = require("./savedMediaAssetIdentity");
const { uploadWithTimeout } = require("./savedUploadTimeout");
const cloudinary = require("../config/cloudinary");
const { randomUUID } = require("crypto");

// Supported File Types
const supportedTypes = {
  jpg: "image",
  png: "image",
  webp: "image",
  gif: "image",

  mp4: "video",
  webm: "video",

  mp3: "audio",
  wav: "audio",

  pdf: "document",
  docx: "document",
  xlsx: "document",
};

// UPLOAD MEDIA
const uploadMedia = async (file, options = {}) => {
  if (!file || !file.buffer || !file.buffer.length) {
    const error = new Error("File is required");
    error.statusCode = 400;
    throw error;
  }

  // Detect actual file type
  const { fileTypeFromBuffer } = await import("file-type");

  const detected = await fileTypeFromBuffer(file.buffer);

  if (!detected || !supportedTypes[detected.ext]) {
    const error = new Error("Unsupported file content");
    error.statusCode = 400;
    throw error;
  }

  let messageType = supportedTypes[detected.ext];
  let mimeType = detected.mime;

  const originalMimeType = String(file.mimetype || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  // Detect browser audio recording
  if (
    detected.ext === "webm" &&
    originalMimeType === "audio/webm"
  ) {
    messageType = "audio";
    mimeType = "audio/webm";
  }

  // Cloudinary Resource Type
  let resourceType = "raw";

  if (messageType === "image") {
    resourceType = "image";
  } else if (
    messageType === "video" ||
    messageType === "audio"
  ) {
    resourceType = "video";
  }

  // Generate Unique Public ID
  let publicId;

  if (options.beforeUpload) {
    // Dedicated Saved Messages asset.
    publicId = createSavedMediaPublicId(
      resourceType,
      detected.ext
    );
  } else {
    // Existing chat media behavior.
    publicId = `man-chat/media/${randomUUID()}`;

    if (resourceType === "raw") {
      publicId += `.${detected.ext}`;
    }
  }

  // Persist upload tracking before any cloud request
  if (options.beforeUpload !== undefined) {
    if (typeof options.beforeUpload !== "function") {
      throw new Error("Invalid upload tracking hook");
    }

    await options.beforeUpload({
      publicId,
      resourceType,
      fileSize: file.size,
    });
  }

  // Upload to Cloudinary
  const result = options.beforeUpload
    ? await uploadWithTimeout(
        cloudinary.uploader,
        {
          public_id: publicId,
          resource_type: resourceType,
          type: "authenticated",
          overwrite: false,
        },
        file.buffer
      )
    : await new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        resource_type: resourceType,
        type: "authenticated",
        overwrite: false,
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      }
    );

    uploadStream.on("error", reject);
    uploadStream.end(file.buffer);
  });

  // Verify uploaded asset identity for tracked uploads
  assertUploadAssetIdentity({
    publicId,
    resourceType,
    result,
    savedUpload: Boolean(options.beforeUpload),
  });

  // Check WebM video dimensions
  if (
    detected.ext === "webm" &&
    Number(result.width) > 0 &&
    Number(result.height) > 0
  ) {
    messageType = "video";
    mimeType = "video/webm";
  }

  // Audio or Video Duration
  const mediaDuration = Number(result.duration);

  const duration =
    Number.isFinite(mediaDuration) && mediaDuration > 0
      ? Math.ceil(mediaDuration)
      : 0;

  return {
    messageType,
    duration,

    attachment: {
      publicId: result.public_id,
      resourceType: result.resource_type,
      format: result.format || detected.ext,
      fileName: file.originalname,
      fileSize: file.size,
      mimeType,
    },
  };
};

module.exports = uploadMedia;