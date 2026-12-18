const SavedMessage = require("../models/SavedMessage");
const cloudinary = require("../config/cloudinary");

const MAX_BYTES = 10 * 1024 * 1024;
const PAGE_SIZE = 30;

const validId = (value) =>
  typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

const inlineTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
]);

// =====================================
// GET PRIVATE SAVED MESSAGES
// =====================================

// ======================================
// SEARCH, FILTER & PAGINATE SAVED MESSAGES
// ======================================

const getSavedMessages = async (req, res) => {
  try {
    const {
      cursor,
      search = "",
      type = "all",
      pinned = "false",
    } = req.query;

    const PAGE_SIZE = 30;

    const allowedTypes = [
      "all",
      "text",
      "image",
      "video",
      "document",
      "audio",
    ];

    // Validate search parameters
    if (
      typeof search !== "string" ||
      search.trim().length > 100 ||
      !allowedTypes.includes(type) ||
      !["true", "false"].includes(pinned)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid search or filter",
      });
    }

    // Owner-only access
    const filter = {
      owner: req.user._id,
      deletedAt: null,
    };

    if (type !== "all") {
      filter.messageType = type;
    }

    if (pinned === "true") {
      filter.isPinned = true;
    }

    // Search note text and file names
    if (search.trim()) {
      const safeSearch = search.trim().replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      filter.$or = [
        {
          text: {
            $regex: safeSearch,
            $options: "i",
          },
        },
        {
          "attachment.fileName": {
            $regex: safeSearch,
            $options: "i",
          },
        },
      ];
    }

    // Pagination
    if (cursor !== undefined) {
      if (
        typeof cursor !== "string" ||
        !/^[a-f0-9]{24}$/i.test(cursor)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid pagination cursor",
        });
      }

      filter._id = {
        $lt: cursor,
      };
    }

    const items = await SavedMessage.find(filter)
      .select("-attachment.publicId -__v")
      .sort({ _id: -1 })
      .limit(PAGE_SIZE + 1);

    const hasMore = items.length > PAGE_SIZE;
    const data = items.slice(0, PAGE_SIZE);

    return res.status(200).json({
      success: true,
      count: data.length,
      hasMore,
      nextCursor: hasMore
        ? String(data[data.length - 1]._id)
        : null,
      data,
    });

  } catch (error) {
    console.error(
      "SAVED MESSAGE SEARCH ERROR:",
      error.name
    );

    return res.status(500).json({
      success: false,
      message: "Failed to search saved messages",
    });
  }
};

// =====================================
// PRIVATE MEDIA VIEW AND DOWNLOAD
// =====================================

async function serveSavedMedia(req, res, download) {
  try {
    const { savedId } = req.params;

    if (!validId(savedId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid saved message ID",
      });
    }

    // Only the actual owner can access the file.
    const savedMessage = await SavedMessage.findOne({
      _id: savedId,
      owner: req.user._id,
      deletedAt: null,
    });

    if (!savedMessage?.attachment?.publicId) {
      return res.status(404).json({
        success: false,
        message: "Saved file not found",
      });
    }

    const attachment = savedMessage.attachment;

    if (
      !["image", "video", "raw"].includes(attachment.resourceType) ||
      !Number.isSafeInteger(attachment.fileSize) ||
      attachment.fileSize < 1 ||
      attachment.fileSize > MAX_BYTES
    ) {
      return res.status(409).json({
        success: false,
        message: "Invalid saved file metadata",
      });
    }

    // Generate private Cloudinary URL
    const options = {
      resource_type: attachment.resourceType,
      type: "authenticated",
      sign_url: true,
      secure: true,
    };

    if (attachment.resourceType !== "raw" && attachment.format) {
      options.format = attachment.format;
    }

    const mediaUrl = cloudinary.url(attachment.publicId, options);

    const response = await fetch(mediaUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok || !response.body) {
      await response.body?.cancel();

      return res.status(502).json({
        success: false,
        message: "Could not retrieve saved file",
      });
    }

    // Check download size
    const declaredSize = Number(response.headers.get("content-length"));

    if (declaredSize > MAX_BYTES) {
      await response.body.cancel();

      return res.status(502).json({
        success: false,
        message: "File exceeds download limit",
      });
    }

    // Read file with strict size limit
    const reader = response.body.getReader();

    const chunks = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        totalBytes += value.byteLength;

        if (totalBytes > MAX_BYTES) {
          await reader.cancel();

          return res.status(502).json({
            success: false,
            message: "File exceeds download limit",
          });
        }

        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }

    const buffer = Buffer.concat(chunks);

    // Security headers
    res.setHeader("Cache-Control", "private, no-store");

    res.setHeader("X-Content-Type-Options", "nosniff");

    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");

    const fileName = attachment.fileName || "saved-file";

    const safeInline = inlineTypes.has(attachment.mimeType);

    if (download || savedMessage.messageType === "document" || !safeInline) {
      res.attachment(fileName);
    } else {
      res.setHeader("Content-Disposition", "inline");
    }

    res.setHeader(
      "Content-Type",
      safeInline ? attachment.mimeType : "application/octet-stream",
    );

    res.setHeader("Content-Length", buffer.length);

    return res.send(buffer);
  } catch (error) {
    console.error("SAVED MEDIA ACCESS ERROR:", error.name);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve saved file",
    });
  }
}

// VIEW SAVED FILE
const viewSavedMedia = (req, res) => {
  return serveSavedMedia(req, res, false);
};

// DOWNLOAD SAVED FILE
const downloadSavedMedia = (req, res) => {
  return serveSavedMedia(req, res, true);
};

// EXPORT ALL FUNCTIONS
module.exports = {
  getSavedMessages,
  viewSavedMedia,
  downloadSavedMedia,
};
