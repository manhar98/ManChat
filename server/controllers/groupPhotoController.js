const mongoose = require("mongoose");
const Group = require("../models/Group");
const cloudinary = require("../config/cloudinary");
const uploadMedia = require("../utils/uploadMedia");
const { readBoundedMedia } = require("../utils/fetchCloudinaryMedia");

// MAXIMUM GROUP PHOTO SIZE: 5 MB
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;

// CHECK GROUP EDIT PERMISSION
const getEditFilter = (groupId, userId) => ({
  _id: groupId,
  isActive: true,

  $and: [
    {
      "members.user": userId,
    },
    {
      $or: [
        {
          "settings.onlyAdminsCanEdit": false,
        },
        {
          members: {
            $elemMatch: {
              user: userId,
              role: "admin",
            },
          },
        },
      ],
    },
  ],
});

// DELETE OLD CLOUDINARY PHOTO
const removePhoto = async (publicId) => {
  if (!publicId) return;

  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      type: "authenticated",
      invalidate: true,
    });
  } catch (error) {
    console.error(
      "Group Photo Cleanup Error:",
      error.message
    );
  }
};

// REAL-TIME GROUP PHOTO UPDATE
const notifyMembers = (req, group, groupPhoto) => {
  const io = req.app.get("io");

  if (!io) return;

  for (const member of group.members) {
    io.to(String(member.user)).emit(
      "group_photo_updated",
      {
        groupId: group._id,
        groupPhoto,
      }
    );
  }
};

// ======================================
// UPLOAD OR CHANGE GROUP PHOTO
// ======================================

const uploadGroupPhoto = async (req, res) => {
  let uploaded = null;
  let saved = false;

  try {
    const { groupId } = req.params;
    const currentUserId = req.user._id;

    // Validate Group ID
    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    // Validate File
    if (!req.file || !req.file.buffer?.length) {
      return res.status(400).json({
        success: false,
        message: "Please select a group photo",
      });
    }

    // Validate File Size
    if (req.file.size > MAX_PHOTO_SIZE) {
      return res.status(413).json({
        success: false,
        message: "Maximum photo size is 5 MB",
      });
    }

    // Check Group Edit Permission
    const filter = getEditFilter(
      groupId,
      currentUserId
    );

    const allowed = await Group.exists(filter);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "Group edit permission denied",
      });
    }

    // Validate Actual Image Content
    const { fileTypeFromBuffer } =
      await import("file-type");

    const detected = await fileTypeFromBuffer(
      req.file.buffer
    );

    if (
      !detected ||
      !["jpg", "png", "webp", "gif"].includes(
        detected.ext
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Only image files are allowed",
      });
    }

    // Upload Private Image
    uploaded = await uploadMedia(req.file);

    const attachment = uploaded.attachment;

    // Protected Backend Photo URL
    const groupPhoto =
      `/api/groups/${groupId}/photo?v=${Date.now()}`;

    // Save Photo And Get Previous Photo
    const oldGroup = await Group.findOneAndUpdate(
      filter,
      {
        $set: {
          groupPhoto,
          groupPhotoPublicId: attachment.publicId,
          groupPhotoFormat: attachment.format,
        },
      },
      {
        returnDocument: "before",
        runValidators: true,
      }
    );

    if (!oldGroup) {
      await removePhoto(attachment.publicId);
      uploaded = null;

      return res.status(403).json({
        success: false,
        message: "Group edit permission denied",
      });
    }

    saved = true;

    // Delete Previous Photo
    await removePhoto(
      oldGroup.groupPhotoPublicId
    );

    // Notify Group Members
    notifyMembers(req, oldGroup, groupPhoto);

    return res.status(200).json({
      success: true,
      message: "Group photo updated successfully",

      data: {
        groupId,
        groupPhoto,
      },
    });

  } catch (error) {
    console.error("Group Photo Upload Error:", error);

    if (uploaded && !saved) {
      await removePhoto(
        uploaded.attachment.publicId
      );
    }

    return res.status(500).json({
      success: false,
      message: "Failed to upload group photo",
    });
  }
};

// ======================================
// GET PRIVATE GROUP PHOTO
// ======================================

const getGroupPhoto = async (req, res) => {
  try {
    const { groupId } = req.params;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    // Only Group Members Can View Photo
    const group = await Group.findOne({
      _id: groupId,
      isActive: true,
      "members.user": currentUserId,
    }).select(
      "groupPhotoPublicId groupPhotoFormat"
    );

    if (!group || !group.groupPhotoPublicId) {
      return res.status(404).json({
        success: false,
        message: "Group photo not found",
      });
    }

    // Generate Private Cloudinary URL
    const options = {
      resource_type: "image",
      type: "authenticated",
      sign_url: true,
      secure: true,
    };

    if (group.groupPhotoFormat) {
      options.format = group.groupPhotoFormat;
    }

    const photoUrl = cloudinary.url(
      group.groupPhotoPublicId,
      options
    );

    const response = await fetch(photoUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      throw new Error(
        `Cloudinary Error: ${response.status}`
      );
    }

    const mimeType = response.headers
      .get("content-type")
      ?.split(";")[0];

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
    ];

    if (!allowedTypes.includes(mimeType)) {
      throw new Error("Invalid photo content");
    }

    const buffer = await readBoundedMedia(response, MAX_PHOTO_SIZE);

    res.setHeader(
      "Cache-Control",
      "private, no-store"
    );

    res.setHeader(
      "X-Content-Type-Options",
      "nosniff"
    );

    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; sandbox"
    );

    res.setHeader("Content-Type", mimeType);

    return res.send(buffer);

  } catch (error) {
    console.error("Get Group Photo Error:", error?.message || "UnknownError");

    return res.status(error?.statusCode === 502 ? 502 : 500).json({
      success: false,
      message: error?.statusCode === 502 ? "Photo exceeds download limit" : "Failed to load group photo",
    });
  }
};

// ======================================
// DELETE GROUP PHOTO
// ======================================

const deleteGroupPhoto = async (req, res) => {
  try {
    const { groupId } = req.params;
    const currentUserId = req.user._id;

    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    const filter = getEditFilter(
      groupId,
      currentUserId
    );

    // Remove Photo From Database
    const oldGroup = await Group.findOneAndUpdate(
      filter,
      {
        $set: {
          groupPhoto: "",
          groupPhotoPublicId: "",
          groupPhotoFormat: "",
        },
      },
      {
        returnDocument: "before",
      }
    );

    if (!oldGroup) {
      return res.status(403).json({
        success: false,
        message: "Group edit permission denied",
      });
    }

    // Delete Cloudinary Photo
    await removePhoto(
      oldGroup.groupPhotoPublicId
    );

    // Notify Group Members
    notifyMembers(req, oldGroup, "");

    return res.status(200).json({
      success: true,
      message: "Group photo deleted successfully",

      data: {
        groupId,
        groupPhoto: "",
      },
    });

  } catch (error) {
    console.error("Delete Group Photo Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete group photo",
    });
  }
};

// EXPORT CONTROLLERS
module.exports = {
  uploadGroupPhoto,
  getGroupPhoto,
  deleteGroupPhoto,
};