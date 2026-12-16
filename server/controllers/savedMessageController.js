const SavedMessage = require("../models/SavedMessage");
const uploadMedia = require("../utils/uploadMedia");
const {
  prepareUpload,
  markUploading,
  markUploaded,
  renewUploadLease,
} = require("../services/savedUploadTrackingService");

const {
  QuotaError,
  getStorageUsage,
  assertCapacity,
  saveWithQuota,
} = require("../services/savedMessageQuotaService");

const MAX_TEXT_LENGTH = 5000;

function validBody(body) {
  return (
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    Object.keys(body).every(
      key => key === "text"
    )
  );
}

// ======================================
// GET PRIVATE STORAGE USAGE
// ======================================

const getSavedStorage = async (req, res) => {
  try {
    const usage = await getStorageUsage(
      req.user._id
    );

    return res.status(200).json({
      success: true,
      data: usage,
    });

  } catch (error) {
    console.error(
      "STORAGE USAGE ERROR:",
      error.name
    );

    return res.status(500).json({
      success: false,
      message: "Failed to load storage usage",
    });
  }
};

// ======================================
// SAVE PRIVATE TEXT NOTE
// ======================================

const saveNote = async (req, res) => {
  try {
    if (
      !req.is("application/json") ||
      !validBody(req.body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid request fields",
      });
    }

    const { text } = req.body;

    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.trim().length > MAX_TEXT_LENGTH
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid note",
      });
    }

    const savedMessage = await saveWithQuota({
      owner: req.user._id,
      text: text.trim(),
      messageType: "text",
    });

    return res.status(201).json({
      success: true,
      message: "Note saved successfully",
      data: savedMessage,
    });

  } catch (error) {
    if (error instanceof QuotaError) {
      return res.status(409).json({
        success: false,
        code: "STORAGE_LIMIT",
        message: error.message,
      });
    }

    console.error(
      "SAVED NOTE ERROR:",
      error.name
    );

    return res.status(500).json({
      success: false,
      message:
        "Save not confirmed. Check saved items before retrying.",
    });
  }
};

// ======================================
// SAVE PRIVATE MEDIA FILE
// ======================================

const saveMedia = async (req, res) => {
  let uploaded = null;
  let saveAttempted = false;
  let tracking = null;

  try {
    const body = req.body || {};

    if (!validBody(body)) {
      return res.status(400).json({
        success: false,
        message: "Invalid request fields",
      });
    }

    const { text = "" } = body;

    if (
      typeof text !== "string" ||
      text.trim().length > MAX_TEXT_LENGTH
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid caption",
      });
    }

    if (
      !req.file ||
      typeof req.file.originalname !== "string" ||
      req.file.originalname.length > 255
    ) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid file",
      });
    }

    // Check storage before Cloudinary upload.
    const usage = await getStorageUsage(
      req.user._id
    );

    assertCapacity(
      usage,
      req.file.size
    );

    // Existing secure upload function.
    uploaded = await uploadMedia(req.file, {
      beforeUpload: async asset => {

        tracking = await prepareUpload({
          owner: req.user._id,
          ...asset,
        });

        await markUploading(
          tracking.trackingId,
          tracking.leaseToken
        );
      },
    });

    if (!tracking) {
      throw new Error("Upload tracking unavailable");
    }

    await markUploaded(
      tracking.trackingId,
      tracking.leaseToken
    );

    const {
      messageType,
      attachment,
      duration = 0,
    } = uploaded;

    if (
      !["image", "video", "document", "audio"]
        .includes(messageType)
    ) {
      const error = new Error(
        "Unsupported media type"
      );

      error.statusCode = 400;
      throw error;
    }

    const fields = {
      owner: req.user._id,
      text: text.trim(),
      messageType,
      attachment,
      duration,
    };

    // Validate before attempting database save.
    await new SavedMessage(fields).validate();

    await renewUploadLease(
      tracking.trackingId,
      tracking.leaseToken
    );

    saveAttempted = true;

    // Recheck quota inside the transaction.
    const savedMessage =
      await saveWithQuota(fields, tracking);

    return res.status(201).json({
      success: true,
      message: "File saved successfully",
      data: savedMessage,
    });

  } catch (error) {
    const quotaExceeded =
      error instanceof QuotaError;

    // Never delete a possibly committed asset here.
    // Keep the persistent tracking record for recovery.
    if (tracking) {
      console.warn(
        "SAVED UPLOAD RECOVERY REQUIRED"
      );
    }

    if (quotaExceeded) {
      return res.status(409).json({
        success: false,
        code: "STORAGE_LIMIT",
        message: error.message,
      });
    }

    console.error(
      "SAVED MEDIA ERROR:",
      {
        errorType:
          error?.name || "UnknownError",

        providerStatus: Number(
          error?.http_code ||
          error?.statusCode ||
          0
        ),
      }
    );

    return res.status(
      error.statusCode === 400 ? 400 : 500
    ).json({
      success: false,

      message: saveAttempted
        ? "Save not confirmed. Check saved items before retrying."
        : "Failed to save media",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  saveNote,
  saveMedia,
  getSavedStorage,
};