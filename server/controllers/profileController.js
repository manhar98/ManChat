
const cloudinary = require("../config/cloudinary");
const User = require("../models/User");

// UPLOAD PROFILE PHOTO
const uploadProfilePhoto = async (req, res) => {
  try {
    // Check image
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select an image",
      });
    }

    // Check user
    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Convert image to Base64
    const imageData = `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`;

    // Upload image to Cloudinary
    const result = await cloudinary.uploader.upload(imageData, {
      folder: "man-chat/profile",
      resource_type: "image",
    });

    // Save old public ID
    const oldPublicId = user.profilePicturePublicId;

    // Save new photo details
    user.profilePicture = result.secure_url;
    user.profilePicturePublicId = result.public_id;

    await user.save();

    // Delete old photo after successful save
    if (oldPublicId) {
      try {
        await cloudinary.uploader.destroy(oldPublicId);
      } catch (error) {
        console.log("Old image deletion failed:", error.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Profile photo uploaded successfully",
      profilePicture: user.profilePicture,
      profilePicturePublicId: user.profilePicturePublicId,
    });

  } catch (error) {
    console.log("PROFILE PHOTO UPLOAD ERROR:");
    console.dir(error, { depth: 5 });

    return res.status(500).json({
      success: false,
      message: error.message || "Profile photo upload failed",
      http_code: error.http_code || null,
    });
  }
};


// DELETE PROFILE PHOTO
const deleteProfilePhoto = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (!user.profilePicturePublicId) {
      return res.status(400).json({
        success: false,
        message: "No profile photo found",
      });
    }

    // Delete image from Cloudinary
    await cloudinary.uploader.destroy(
      user.profilePicturePublicId
    );

    // Remove photo from database
    user.profilePicture = "";
    user.profilePicturePublicId = "";

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Profile photo deleted successfully",
    });

  } catch (error) {
    console.log("PROFILE PHOTO DELETE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Profile photo delete failed",
    });
  }
};


module.exports = {
  uploadProfilePhoto,
  deleteProfilePhoto,
};
