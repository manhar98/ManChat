const mongoose = require("mongoose");
const Group = require("../models/Group");
const GroupMessage = require("../models/GroupMessage");
const cloudinary = require("../config/cloudinary");
const uploadMedia = require("../utils/uploadMedia");
const { readBoundedMedia } = require("../utils/fetchCloudinaryMedia");

// CHECK GROUP SEND PERMISSION
const getSendFilter = (groupId, userId) => ({
  _id: groupId,
  isActive: true,

  $and: [
    {
      "members.user": userId,
    },
    {
      $or: [
        {
          "settings.onlyAdminsCanSend": false,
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

// ======================================
// SEND GROUP MEDIA MESSAGE
// ======================================

const sendGroupMedia = async (req, res) => {
  let uploaded = null;
  let saved = false;

  try {
    const { groupId } = req.params;

    const {
      text = "",
      isVoiceMessage = "false",
    } = req.body || {};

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
        message: "Please select a file",
      });
    }

    // Validate Caption
    if (
      typeof text !== "string" ||
      text.trim().length > 5000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid caption",
      });
    }

    const isVoice =
      isVoiceMessage === true ||
      isVoiceMessage === "true";

    // Check Group Membership and Permissions
    const filter = getSendFilter(
      groupId,
      currentUserId
    );

    const group = await Group.findOne(filter);

    if (!group) {
      return res.status(403).json({
        success: false,
        message: "Group messaging permission denied",
      });
    }

    // Upload Media to Cloudinary
    uploaded = await uploadMedia(req.file);

    const {
      messageType,
      attachment,
      duration = 0,
    } = uploaded;

    // Validate Voice Message
    if (isVoice && messageType !== "audio") {
      const error = new Error(
        "Voice message must be an audio file"
      );

      error.statusCode = 400;

      throw error;
    }

    // Recheck Permission After Upload
    const stillAllowed = await Group.exists(filter);

    if (!stillAllowed) {
      const error = new Error(
        "Group messaging permission denied"
      );

      error.statusCode = 403;

      throw error;
    }

    // Media Labels
    const labels = {
      image: "📷 Photo",
      video: "🎥 Video",
      audio: "🎵 Audio",
      document: "📄 Document",
    };

    // Validate Duration
    const validDuration =
      Number.isFinite(duration) && duration > 0
        ? duration
        : 0;

    // Save Group Message
    const newMessage = await GroupMessage.create({
      group: groupId,

      sender: currentUserId,

      text: isVoice
        ? "🎙️ Voice message"
        : text.trim() ||
          labels[messageType] ||
          "Attachment",

      messageType,

      attachment,

      isVoiceMessage: isVoice,

      duration: validDuration,

      isForwarded: false,

      replyTo: null,

      deliveredTo: [],

      seenBy: [],
    });

    saved = true;

    // Get Sender Information
    await newMessage.populate(
      "sender",
      "_id name"
    );

    // Prepare Safe Message Data
    const messageData = newMessage.toObject();

    delete messageData.starredBy;
    delete messageData.deletedFor;

    // Update Group Activity
    const latestGroup =
      await Group.findOneAndUpdate(
        {
          _id: groupId,
          isActive: true,
        },
        {
          $set: {
            updatedAt: new Date(),
          },
        },
        {
          new: true,
        }
      ).lean();

    // Real-time Socket.IO Update
    const io = req.app.get("io");

    if (io && latestGroup) {
      for (const member of latestGroup.members) {
        if (
          new Date(member.joinedAt) <=
          new Date(newMessage.createdAt)
        ) {
          io.to(String(member.user)).emit(
            "new_group_message",
            messageData
          );
        }
      }
    }

    return res.status(201).json({
      success: true,

      message: isVoice
        ? "Group voice message sent successfully"
        : "Group media sent successfully",

      data: messageData,
    });

  } catch (error) {
    console.error("Group Media Upload Error:", error);

    // Remove Upload If Message Was Not Saved
    if (uploaded && !saved) {
      try {
        await cloudinary.uploader.destroy(
          uploaded.attachment.publicId,
          {
            resource_type:
              uploaded.attachment.resourceType,

            type: "authenticated",
          }
        );
      } catch (cleanupError) {
        console.error(
          "Group Media Cleanup Error:",
          cleanupError.message
        );
      }
    }

    const status = [400, 403, 413].includes(
      error.statusCode
    )
      ? error.statusCode
      : 500;

    return res.status(status).json({
      success: false,

      message:
        status === 500
          ? "Failed to send group media"
          : error.message,
    });
  }
};

// ======================================
// GET PRIVATE GROUP MEDIA
// ======================================

const getGroupMedia = async (req, res) => {
  try {
    const { groupId, messageId } = req.params;

    const currentUserId = req.user._id;

    // Validate IDs
    if (
      !mongoose.isValidObjectId(groupId) ||
      !mongoose.isValidObjectId(messageId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid group or message ID",
      });
    }

    // Check Group Membership
    const group = await Group.findOne({
      _id: groupId,

      isActive: true,

      "members.user": currentUserId,
    }).lean();

    if (!group) {
      return res.status(404).json({
        success: false,
        message: "Group not found or access denied",
      });
    }

    const currentMember = group.members.find(
      (member) =>
        String(member.user) ===
        String(currentUserId)
    );

    // Find Accessible Media Message
    const message = await GroupMessage.findOne({
      _id: messageId,

      group: groupId,

      isDeletedForEveryone: { $ne: true },

      deletedFor: { $ne: currentUserId },

      createdAt: {
        $gte: currentMember.joinedAt,
      },
    });

    if (!message || !message.attachment?.publicId) {
      return res.status(404).json({
        success: false,
        message: "Media not found or access denied",
      });
    }

    const attachment = message.attachment;

    // Generate Private Cloudinary URL
    const options = {
      resource_type: attachment.resourceType,

      type: "authenticated",

      sign_url: true,

      secure: true,
    };

    if (
      attachment.resourceType !== "raw" &&
      attachment.format
    ) {
      options.format = attachment.format;
    }

    const mediaUrl = cloudinary.url(
      attachment.publicId,
      options
    );

    // Fetch Private Media
    const response = await fetch(mediaUrl, {
      redirect: "error",

      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      throw new Error(
        `Cloudinary Error: ${response.status}`
      );
    }

    const buffer = await readBoundedMedia(response, 10 * 1024 * 1024);

    // Security Headers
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

    // Document Download
    if (message.messageType === "document") {
      res.attachment(
        attachment.fileName || "document"
      );
    } else {
      res.setHeader(
        "Content-Disposition",
        "inline"
      );
    }

    // Content Type
    res.setHeader(
      "Content-Type",

      attachment.mimeType ||
        "application/octet-stream"
    );

    return res.send(buffer);

  } catch (error) {
    console.error("Get Group Media Error:", error?.message || "UnknownError");

    return res.status(error?.statusCode === 502 ? 502 : 500).json({
      success: false,
      message: error?.statusCode === 502 ? "Media exceeds download limit" : "Failed to load group media",
    });
  }
};

// EXPORT CONTROLLERS
module.exports = {
  sendGroupMedia,
  getGroupMedia,
};