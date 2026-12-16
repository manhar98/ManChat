const SavedMessage = require("../models/SavedMessage");

const validId = value =>
  typeof value === "string" &&
  /^[a-f0-9]{24}$/i.test(value);

function validBody(req, key) {
  return (
    req.is("application/json") &&
    req.body &&
    typeof req.body === "object" &&
    !Array.isArray(req.body) &&
    Object.keys(req.body).length === 1 &&
    Object.hasOwn(req.body, key)
  );
}

// ======================================
// EDIT SAVED NOTE OR FILE CAPTION
// ======================================

const editSavedMessage = async (req, res) => {
  try {
    const { savedId } = req.params;

    if (!validId(savedId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid saved message ID",
      });
    }

    if (
      !validBody(req, "text") ||
      typeof req.body.text !== "string" ||
      req.body.text.trim().length > 5000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid note or caption",
      });
    }

    const text = req.body.text.trim();

    const filter = {
      _id: savedId,
      owner: req.user._id,
      deletedAt: null,
    };

    const current = await SavedMessage.findOne(filter);

    if (!current) {
      return res.status(404).json({
        success: false,
        message: "Saved message not found",
      });
    }

    if (current.messageType === "text" && !text) {
      return res.status(400).json({
        success: false,
        message: "Note cannot be empty",
      });
    }

    const item = await SavedMessage.findOneAndUpdate(
      filter,
      {
        $set: { text },
      },
      {
        new: true,
        runValidators: true,
      }
    ).select("-attachment.publicId -__v");

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Saved message not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Saved message updated successfully",
      data: item,
    });

  } catch (error) {
    console.error("SAVED EDIT ERROR:", error.name);

    return res.status(500).json({
      success: false,
      message: "Could not update saved message",
    });
  }
};

// ======================================
// PIN OR UNPIN SAVED MESSAGE
// ======================================

const pinSavedMessage = async (req, res) => {
  try {
    const { savedId } = req.params;

    if (!validId(savedId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid saved message ID",
      });
    }

    if (
      !validBody(req, "isPinned") ||
      typeof req.body.isPinned !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid pin status",
      });
    }

    const { isPinned } = req.body;

    const item = await SavedMessage.findOneAndUpdate(
      {
        _id: savedId,
        owner: req.user._id,
        deletedAt: null,
      },
      {
        $set: { isPinned },
      },
      {
        new: true,
        runValidators: true,
      }
    ).select("-attachment.publicId -__v");

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Saved message not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: isPinned
        ? "Saved message pinned"
        : "Saved message unpinned",
      data: item,
    });

  } catch (error) {
    console.error("SAVED PIN ERROR:", error.name);

    return res.status(500).json({
      success: false,
      message: "Could not update pin status",
    });
  }
};

// ======================================
// DELETE PRIVATE SAVED MESSAGE
// ======================================

const deleteSavedMessage = async (req, res) => {
  try {
    const { savedId } = req.params;

    if (!validId(savedId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid saved message ID",
      });
    }

    const filter = {
      _id: savedId,
      owner: req.user._id,
    };

    // First hide the file from private storage.
    let item = await SavedMessage.findOneAndUpdate(
      {
        ...filter,
        deletedAt: null,
      },
      {
        $set: {
          deletedAt: new Date(),
          isPinned: false,
        },
      },
      {
        new: true,
      }
    );

    // Allow cleanup retry if a previous deletion failed.
    if (!item) {
      item = await SavedMessage.findOne(filter);
    }

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Saved message not found",
      });
    }

    // Keep media tombstones for the cleanup worker.
    if (item.attachment || item.messageType !== "text") {
      return res.status(202).json({
        success: true,
        cleanupPending: true,
        savedId,
        message: "Item hidden. Secure media cleanup pending.",
      });
    }

    // Text notes have no Cloudinary asset.
    await SavedMessage.deleteOne({
      ...filter,
      deletedAt: { $ne: null },
      messageType: "text",
      attachment: null,
    });

    return res.status(200).json({
      success: true,
      cleanupPending: false,
      message: "Saved message deleted successfully",
    });

  } catch (error) {
    console.error("SAVED DELETE ERROR:", error.name);

    return res.status(500).json({
      success: false,
      message: "Could not confirm saved message deletion",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  editSavedMessage,
  pinSavedMessage,
  deleteSavedMessage,
};