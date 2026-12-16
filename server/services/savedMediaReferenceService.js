const mongoose = require("mongoose");

const Message = require("../models/Message");
const GroupMessage = require("../models/GroupMessage");
const SavedMessage = require("../models/SavedMessage");
const Status = require("../models/Status");
const Group = require("../models/Group");
const User = require("../models/User");

// ======================================
// VALIDATE CLOUDINARY ASSET
// ======================================

function validatePublicId(publicId) {
  if (
    typeof publicId !== "string" ||
    publicId.length < 1 ||
    publicId.length > 500 ||
    !publicId.startsWith("man-chat/media/") ||
    publicId.includes("..")
  ) {
    throw new Error("Invalid Cloudinary public ID");
  }

  return true;
}

// ======================================
// CHECK ALL MEDIA REFERENCES
// ======================================

async function findAssetReferences(
  publicId,
  options = {},
  models = {
    Message,
    GroupMessage,
    SavedMessage,
    Status,
    Group,
    User,
  }
) {
  validatePublicId(publicId);

  const { excludeSavedId } = options;

  if (
    excludeSavedId !== undefined &&
    !/^[a-f0-9]{24}$/i.test(String(excludeSavedId))
  ) {
    throw new Error("Invalid saved message ID");
  }

  const savedFilter = {
    "attachment.publicId": publicId,
  };

  // Exclude only the deleted saved item
  // currently being cleaned.

  if (excludeSavedId !== undefined) {
    savedFilter.$nor = [
      {
        _id: new mongoose.Types.ObjectId(
          String(excludeSavedId)
        ),
        deletedAt: { $ne: null },
      },
    ];
  }

  const checks = [
    [
      "personal_chat",
      models.Message,
      {
        "attachment.publicId": publicId,
      },
    ],

    [
      "group_chat",
      models.GroupMessage,
      {
        "attachment.publicId": publicId,
      },
    ],

    [
      "saved_messages",
      models.SavedMessage,
      savedFilter,
    ],

    [
      "status",
      models.Status,
      {
        "attachment.publicId": publicId,
      },
    ],

    [
      "group_photo",
      models.Group,
      {
        groupPhotoPublicId: publicId,
      },
    ],

    [
      "profile_photo",
      models.User,
      {
        profilePicturePublicId: publicId,
      },
    ],
  ];

  const results = await Promise.all(
    checks.map(
      async ([module, Model, filter]) => {
        if (!Model || typeof Model.exists !== "function") {
          throw new Error(
            "Reference model unavailable: " + module
          );
        }

        const exists = await Model.exists(filter);

        return exists ? module : null;
      }
    )
  );

  return results.filter(Boolean);
}

// ======================================
// VERIFY ASSET REFERENCE SAFETY
// ======================================

async function checkAssetProtection(
  publicId,
  options = {},
  models
) {
  try {
    const references = await findAssetReferences(
      publicId,
      options,
      models
    );

    return {
      checked: true,
      protected: references.length > 0,
      references,
      reason: references.length > 0
        ? "ASSET_REFERENCE_FOUND"
        : "NO_REFERENCES_FOUND",
    };

  } catch {
    // Fail closed:
    // Database or validation errors must
    // prevent automatic deletion.

    return {
      checked: false,
      protected: true,
      references: [],
      reason: "REFERENCE_CHECK_FAILED",
    };
  }
}

module.exports = {
  validatePublicId,
  findAssetReferences,
  checkAssetProtection,
};