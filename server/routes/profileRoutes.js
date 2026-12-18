const express = require("express");
const router = express.Router();

const protect = require("../middleware/authMiddleware");
const { limiter } = require("../middleware/apiSecurity");
const upload = require("../middleware/uploadMiddleware");
const { validateUpload } = require("../utils/validateUpload");
const uploadPhotoLimit = limiter({ limit: 5, windowMs: 60000, key: req => String(req.user._id) });
const deletePhotoLimit = limiter({ limit: 10, windowMs: 60000, key: req => String(req.user._id) });
const parsePhoto = upload.single("photo");
function securePhoto(req,res,next) {
  parsePhoto(req,res,async error => {
    if(error) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({success:false,message:"Invalid image upload"});
    try { await validateUpload(req.file,{profile:true}); } catch(error) { return res.status(error.statusCode || 400).json({success:false,message:"Invalid, oversized or unsupported image"}); }
    next();
  });
}

const {
  uploadProfilePhoto,
  deleteProfilePhoto,
} = require("../controllers/profileController");

// Upload Profile Photo
router.put(
  "/upload-photo",
  protect,
  uploadPhotoLimit,
  securePhoto,
  uploadProfilePhoto
);

// Delete Profile Photo
router.delete(
  "/delete-photo",
  protect,
  deletePhotoLimit,
  deleteProfilePhoto
);

module.exports = router;