const multer = require("multer");
const { validateUpload } = require("../utils/validateUpload");

// Memory Storage
const storage = multer.memoryStorage();

// Allowed MIME Types
const allowedMimeTypes = [
  // Images
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",

  // Videos
  "video/mp4",
  "video/webm",

  // Audio and Voice Messages
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",

  // Documents
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

// File Filter
const fileFilter = (req, file, cb) => {
  const mimeType = file.mimetype
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (allowedMimeTypes.includes(mimeType)) {
    cb(null, true);
  } else {
    cb(new Error("File type is not supported"), false);
  }
};

// Upload Configuration
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
    parts: 6,
    fields: 5,
    fieldSize: 20 * 1024,
  },
}).single("file");

// Media Upload Middleware
const mediaUpload = (req, res, next) => {
  upload(req, res, async (error) => {
    if (error) {
      return res.status(
        error.code === "LIMIT_FILE_SIZE" ? 413 : 400
      ).json({
        success: false,
        message:
          error.code === "LIMIT_FILE_SIZE"
            ? "Maximum file size is 10 MB"
            : "Invalid or unsupported file upload",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a file",
      });
    }

    try { await validateUpload(req.file); } catch (error) {
      return res.status(error.statusCode || 400).json({success:false,message:"Invalid, oversized or unsupported file content"});
    }
    next();
  });
};

module.exports = mediaUpload;